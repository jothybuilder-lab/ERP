import crypto from 'crypto';
import os from 'os';
import { prisma } from '../lib/prisma';
import { AuditService } from '../services/audit.service';
import { verifyArtifactContent, ArtifactKind, Row } from './artifacts';
import { sha256Hex } from './canonical';
import { APP_TAG, backupConfig, backupEnvironment, DELETED_PROJECT_FILE_NAME, FOLDER_NAMES, productionRootFolderId, PROJECT_FILE_NAME } from './config';
import { Db, toNum, ts, withDb, withTx } from './db';
import { DriveClient, DriveError, DriveFile } from './drive';
import { BackupStateRow, checkIdentity, currentXmax, DbIdentity, loadState, probeIdentity } from './identity';
import { SecretDetectedError } from './sanitize';
import { captureSnapshot, loadStagedArtifact } from './snapshot';
import { istDate, istMinutes, SCHEDULED_MINUTE_IST } from './time';

// ---------------------------------------------------------------------------------------------------------------
// Errors and constants
// ---------------------------------------------------------------------------------------------------------------
export class BackupError extends Error {
  constructor(readonly code: string, message: string, readonly httpStatus = 409) {
    super(message);
    this.name = 'BackupError';
  }
}
class FenceLostError extends Error {
  constructor() {
    super('Run lease was taken over by another worker; this worker stopped (fencing).');
    this.name = 'FenceLostError';
  }
}
/** Item needs an admin decision; an anomaly has been recorded. */
class ItemBlocked extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}
/** Item cannot proceed now (ambiguous write / transient); it will be retried with backoff. */
class ItemDeferred extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}
class ItemFailedPermanently extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export const TERMINAL_RUN = ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED', 'ABANDONED'];
const ACTIVE_RUN = ['CAPTURING', 'RUNNING', 'FINALIZING'];
const ITEM_OK = ['VERIFIED', 'UNCHANGED', 'SUPERSEDED'];
const ITEM_WORKABLE = ['PENDING', 'AMBIGUOUS', 'IN_PROGRESS'];

const EXPECTED_TRIGGERS: Array<[string, string]> = (() => {
  const out: Array<[string, string]> = [];
  const protectedTables = ['Project', 'Client', 'WorkPackage', 'Quotation', 'QuotationItem', 'Budget', 'BudgetRevision',
    'Expense', 'ExpenseHistory', 'LabourRecord', 'MaterialRecord', 'MaterialHistory', 'ClientPayment', 'ProjectUpdate',
    'ProjectAssignment', 'User', 'AuditLog'];
  for (const t of protectedTables) out.push([t, 'jb_backup_tombstone'], [t, 'jb_backup_no_truncate']);
  for (const t of ['BackupState', 'BackupIncarnation', 'BackupRun', 'BackupSnapshot', 'BackupSnapshotChunk', 'BackupRunItem',
    'BackupUploadIntent', 'BackupFileRecord', 'BackupDriveFolder', 'ProjectBackupState', 'DailyBackup', 'BackupTombstone', 'BackupAnomaly']) {
    out.push([t, 'jb_backup_no_truncate']);
  }
  for (const t of ['BackupTombstone', 'BackupIncarnation', 'BackupFileRecord']) out.push([t, 'jb_backup_append_only']);
  for (const t of ['BackupState', 'BackupRun', 'BackupSnapshot', 'BackupRunItem', 'BackupUploadIntent', 'BackupDriveFolder',
    'ProjectBackupState', 'DailyBackup', 'BackupAnomaly']) out.push([t, 'jb_backup_no_delete']);
  for (const t of ['Quotation', 'Budget', 'Expense', 'LabourRecord', 'MaterialRecord', 'ClientPayment', 'AuditLog']) out.push([t, 'jb_backup_ref_cleared']);
  out.push(['BackupState', 'jb_backup_state_guard'], ['ProjectBackupState', 'jb_backup_project_state_guard'],
    ['DailyBackup', 'jb_backup_daily_guard'], ['BackupSnapshotChunk', 'jb_backup_chunk_delete_guard']);
  return out;
})();

export async function checkTombstoneProtection(db: Db): Promise<{ ok: boolean; expected: number; present: number; missing: string[] }> {
  const { rows } = await db.query<{ rel: string; name: string }>(
    `SELECT c.relname AS rel, t.tgname AS name FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema() AND t.tgname LIKE 'jb_backup%' AND NOT t.tgisinternal AND t.tgenabled <> 'D'`
  );
  const have = new Set(rows.map((r) => `${r.rel}.${r.name}`));
  const missing = EXPECTED_TRIGGERS.map(([t, n]) => `${t}.${n}`).filter((k) => !have.has(k));
  return { ok: missing.length === 0, expected: EXPECTED_TRIGGERS.length, present: EXPECTED_TRIGGERS.length - missing.length, missing };
}

function errText(err: unknown): string {
  return String((err as Error)?.message || err || 'Unknown error').slice(0, 500);
}

async function recordAnomaly(db: Db, a: {
  kind: string; severity?: 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL'; projectId?: string | null; backupDate?: string | null;
  driveFileId?: string | null; runId?: string | null; message: string; details?: Row; status?: 'OPEN' | 'RESOLVED';
}): Promise<void> {
  // De-duplicate: one OPEN anomaly per kind + subject.
  if ((a.status || 'OPEN') === 'OPEN') {
    const dup = await db.query(
      `SELECT 1 FROM "BackupAnomaly" WHERE "status" = 'OPEN' AND "kind" = $1 AND "projectId" IS NOT DISTINCT FROM $2
          AND "backupDate" IS NOT DISTINCT FROM $3::date AND "driveFileId" IS NOT DISTINCT FROM $4`,
      [a.kind, a.projectId ?? null, a.backupDate ?? null, a.driveFileId ?? null]
    );
    if (dup.rowCount) return;
  }
  const now = ts();
  await db.query(
    `INSERT INTO "BackupAnomaly" ("id", "kind", "severity", "status", "projectId", "backupDate", "driveFileId", "runId", "message",
            "details", "resolvedAt", "createdAt", "updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,$12,$12)`,
    [crypto.randomUUID(), a.kind, a.severity || 'WARNING', a.status || 'OPEN', a.projectId ?? null, a.backupDate ?? null,
      a.driveFileId ?? null, a.runId ?? null, a.message.slice(0, 1000), a.details ? JSON.stringify(a.details) : null,
      a.status === 'RESOLVED' ? now : null, now]
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Drive root, folders and witness
// ---------------------------------------------------------------------------------------------------------------
async function driveRoot(): Promise<{ rootFolderId: string; status: string; folderStatus: string }> {
  const conn = await prisma.googleDriveConnection.findUnique({ where: { singletonKey: 'PRIMARY' } });
  if (!conn || conn.status !== 'CONNECTED') {
    throw new BackupError(conn?.status === 'REAUTH_REQUIRED' ? 'DRIVE_REAUTH_REQUIRED' : 'DRIVE_NOT_CONNECTED',
      conn?.status === 'REAUTH_REQUIRED' ? 'Google Drive needs to be reconnected by an Admin.' : 'Google Drive is not connected.');
  }
  if (!conn.rootFolderId || conn.folderAccessStatus !== 'VERIFIED') {
    throw new BackupError('DRIVE_FOLDER_UNVERIFIED', 'The ERP-Files root folder has not been verified.');
  }
  if (backupEnvironment() === 'sandbox' && productionRootFolderId() && conn.rootFolderId === productionRootFolderId()) {
    throw new BackupError('SANDBOX_USES_PRODUCTION_FOLDER', 'Sandbox mode refuses to write into the production Drive folder.');
  }
  return { rootFolderId: conn.rootFolderId, status: conn.status, folderStatus: conn.folderAccessStatus };
}

function safeFolderName(code: string, name: string): string {
  const clean = (s: string) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  return `${clean(code) || 'NO-CODE'} - ${clean(name) || 'Unnamed'}`.slice(0, 150);
}

interface FolderCache { verified: Map<string, string> }

async function ensureFolder(cache: FolderCache, p: {
  key: string; name: string; parentId: string; projectId?: string | null; props: Record<string, string>;
}): Promise<string> {
  const cached = cache.verified.get(p.key);
  if (cached) return cached;

  let row = await withDb(async (db) => (await db.query<Row>(`SELECT * FROM "BackupDriveFolder" WHERE "folderKey" = $1`, [p.key])).rows[0]);
  if (!row || row.status === 'RECREATE') {
    const [id] = await DriveClient.generateIds(1);
    await withDb(async (db) => {
      if (row) {
        await db.query(`UPDATE "BackupDriveFolder" SET "driveFolderId" = $2, "parentDriveFolderId" = $3, "status" = 'PENDING', "updatedAt" = $4
                         WHERE "folderKey" = $1 AND "status" = 'RECREATE'`, [p.key, id, p.parentId, ts()]);
      } else {
        await db.query(
          `INSERT INTO "BackupDriveFolder" ("id", "folderKey", "driveFolderId", "parentDriveFolderId", "name", "projectId", "status", "createdAt", "updatedAt")
           VALUES ($1,$2,$3,$4,$5,$6,'PENDING',$7,$7) ON CONFLICT ("folderKey") DO NOTHING`,
          [crypto.randomUUID(), p.key, id, p.parentId, p.name, p.projectId ?? null, ts()]
        );
      }
    });
    row = await withDb(async (db) => (await db.query<Row>(`SELECT * FROM "BackupDriveFolder" WHERE "folderKey" = $1`, [p.key])).rows[0]);
  }

  const folderId = String(row.driveFolderId);
  const existing = await DriveClient.getFile(folderId);
  if (row.status === 'CREATED') {
    if (!existing || existing.trashed || !(existing.parents || []).includes(String(row.parentDriveFolderId))) {
      await withDb((db) => recordAnomaly(db, {
        kind: 'FOLDER_MISSING', severity: 'ERROR', projectId: p.projectId ?? null, driveFileId: folderId,
        message: `Backup folder "${row.name}" is missing, trashed or moved on Google Drive. Choose RECREATE to create a new one.`,
        details: { folderKey: p.key },
      }));
      throw new ItemBlocked('FOLDER_MISSING', `Backup folder "${row.name}" is missing, trashed or moved.`);
    }
  } else if (!existing) {
    try {
      await DriveClient.createFolder({ id: folderId, name: p.name, parentId: p.parentId, appProperties: p.props });
    } catch (err) {
      if (!(err instanceof DriveError && err.kind === 'CONFLICT')) throw err;
    }
    const check = await DriveClient.getFile(folderId);
    if (!check) throw new ItemDeferred('FOLDER_CREATE_UNCONFIRMED', `Folder "${p.name}" creation not yet visible.`);
  }
  await withDb((db) => db.query(`UPDATE "BackupDriveFolder" SET "status" = 'CREATED', "verifiedAt" = $2, "updatedAt" = $2 WHERE "folderKey" = $1`, [p.key, ts()]));
  cache.verified.set(p.key, folderId);
  return folderId;
}

async function ensureTopFolders(cache: FolderCache, rootFolderId: string, identityHash: string, incarnationId: string) {
  const projects = await ensureFolder(cache, {
    key: 'projects-root', name: FOLDER_NAMES.projects, parentId: rootFolderId,
    props: { jbApp: APP_TAG, jbKind: 'PROJECTS_ROOT', jbDbIdentity: identityHash, jbIncarnation: incarnationId, jbMaxGen: '0', jbMaxXid: '0' },
  });
  const daily = await ensureFolder(cache, {
    key: 'daily-root', name: FOLDER_NAMES.daily, parentId: rootFolderId, props: { jbApp: APP_TAG, jbKind: 'DAILY_ROOT' },
  });
  return { projects, daily };
}

/**
 * The backup tree is bound to the root folder it was created in. If an Admin later picks a different ERP-Files folder,
 * runs stop instead of silently writing to the old folder or splitting backups across two trees.
 */
async function checkRootUnchanged(db: Db, rootFolderId: string): Promise<{ ok: boolean; code?: string; message?: string }> {
  const rows = (await db.query<Row>(`SELECT "folderKey", "parentDriveFolderId" FROM "BackupDriveFolder" WHERE "folderKey" IN ('projects-root', 'daily-root')`)).rows;
  const moved = rows.filter((r) => String(r.parentDriveFolderId) !== rootFolderId);
  if (moved.length) {
    return { ok: false, code: 'DRIVE_ROOT_CHANGED', message: 'The selected Google Drive folder differs from the folder these backups were created in. Select the original ERP-Files folder again; moving backups to a new folder is not automatic.' };
  }
  return { ok: true };
}

/** Before the first enable: refuse a root folder that already contains backup folders written by another database. */
async function assertRootNotInUse(db: Db, rootFolderId: string) {
  const own = (await db.query(`SELECT 1 FROM "BackupDriveFolder" WHERE "folderKey" = 'projects-root'`)).rowCount;
  if (own) return;
  const children = await DriveClient.listChildren(rootFolderId);
  const foreign = children.filter((f) => f.appProperties?.jbApp === APP_TAG && ['PROJECTS_ROOT', 'DAILY_ROOT'].includes(String(f.appProperties?.jbKind)));
  if (foreign.length) {
    throw new BackupError('DRIVE_FOLDER_IN_USE', 'This Google Drive folder already contains ERP backups written by another database (or an earlier installation). Choose an empty folder; existing backups are never taken over automatically.');
  }
}

interface Witness { incarnation: string | null; maxGen: number; maxXid: string; identity: string | null; folderId: string | null }

async function readWitness(): Promise<Witness | null> {
  const row = await withDb(async (db) => (await db.query<Row>(`SELECT * FROM "BackupDriveFolder" WHERE "folderKey" = 'projects-root' AND "status" = 'CREATED'`)).rows[0]);
  if (!row) return null;
  const f = await DriveClient.getFile(String(row.driveFolderId));
  if (!f) return null;
  const p = f.appProperties || {};
  return {
    incarnation: p.jbIncarnation || null,
    maxGen: Number(p.jbMaxGen || 0),
    maxXid: String(p.jbMaxXid || '0'),
    identity: p.jbDbIdentity || null,
    folderId: f.id,
  };
}

/** Fail-closed comparison of the database with what Drive already recorded (restore / fork detection). */
async function checkWitness(db: Db, state: BackupStateRow, identity: DbIdentity, w: Witness | null): Promise<{ ok: boolean; code?: string; message?: string }> {
  if (!w) return { ok: true };
  if (w.identity && w.identity !== identity.hash) {
    return { ok: false, code: 'DRIVE_IDENTITY_MISMATCH', message: 'The Drive backup folder belongs to a different database identity (another branch or database).' };
  }
  if (w.incarnation && w.incarnation === state.incarnationId) {
    const xmax = await currentXmax(db);
    if (w.maxGen > toNum(state.lastGeneration)) {
      return { ok: false, code: 'REGRESSION_DETECTED', message: `Drive holds generation ${w.maxGen} but the database is at ${state.lastGeneration}: the database appears to have been restored or rolled back.` };
    }
    if (BigInt(w.maxXid) > BigInt(xmax)) {
      return { ok: false, code: 'REGRESSION_DETECTED', message: 'The database transaction id is lower than one already recorded on Drive: the database appears to have been restored or rolled back.' };
    }
  } else if (w.incarnation) {
    const known = await db.query(`SELECT 1 FROM "BackupIncarnation" WHERE "id" = $1 AND "seq" < $2`, [w.incarnation, state.incarnationSeq]);
    if (!known.rowCount) {
      return { ok: false, code: 'INCARNATION_MISMATCH', message: 'Drive was last written by an incarnation that is not an ancestor of this database. A controlled incarnation rotation is required.' };
    }
  }
  return { ok: true };
}

async function updateWitness(folderId: string, state: BackupStateRow, identityHash: string, generation: number, w: Witness | null) {
  const maxGen = Math.max(generation, w && w.incarnation === state.incarnationId ? w.maxGen : 0);
  const prevXid = w && w.incarnation === state.incarnationId ? BigInt(w.maxXid) : 0n;
  const xid = BigInt(state.lastCaptureXmax) > prevXid ? BigInt(state.lastCaptureXmax) : prevXid;
  await DriveClient.updateMetadata(folderId, {
    appProperties: { jbApp: APP_TAG, jbKind: 'PROJECTS_ROOT', jbDbIdentity: identityHash, jbIncarnation: state.incarnationId, jbMaxGen: String(maxGen), jbMaxXid: xid.toString() },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Preflight
// ---------------------------------------------------------------------------------------------------------------
export interface PreflightResult {
  ok: boolean;
  code: string | null;
  message: string | null;
  state: BackupStateRow | null;
  identity: DbIdentity | null;
  rootFolderId: string | null;
  quota: { limit: number | null; usage: number; free: number | null } | null;
}

export async function preflight(opts: { requireEnabled: boolean; checkDrive: boolean }): Promise<PreflightResult> {
  const out: PreflightResult = { ok: false, code: null, message: null, state: null, identity: null, rootFolderId: null, quota: null };
  const fail = (code: string, message: string) => ({ ...out, ok: false, code, message });
  try {
    return await withDb(async (db) => {
      let state: BackupStateRow;
      try {
        state = await loadState(db);
      } catch (err) {
        return fail('INCARNATION_MISSING', errText(err));
      }
      out.state = state;
      const trig = await checkTombstoneProtection(db);
      if (!trig.ok) return fail('TOMBSTONE_PROTECTION_MISSING', `Tombstone protection triggers missing: ${trig.missing.slice(0, 5).join(', ')}${trig.missing.length > 5 ? '…' : ''}`);
      const identity = await probeIdentity(db, state.instanceId);
      out.identity = identity;
      const idc = checkIdentity(identity, state.boundIdentityHash, opts.requireEnabled);
      if (!idc.ok) return fail(idc.code!, idc.message!);
      if (opts.requireEnabled && !state.enabled) return fail('BACKUPS_DISABLED', 'Backups are not enabled.');
      if (state.regressionDetected) return fail('REGRESSION_DETECTED', state.regressionDetail || 'Database regression detected; rotate the incarnation.');
      if (!opts.checkDrive) return { ...out, ok: true };

      const root = await driveRoot();
      out.rootFolderId = root.rootFolderId;
      const rootCheck = await checkRootUnchanged(db, root.rootFolderId);
      if (!rootCheck.ok) return fail(rootCheck.code!, rootCheck.message!);
      const w = await readWitness();
      const wc = await checkWitness(db, state, identity, w);
      if (!wc.ok) {
        if (wc.code === 'REGRESSION_DETECTED' || wc.code === 'INCARNATION_MISMATCH') {
          await db.query(`UPDATE "BackupState" SET "regressionDetected" = true, "regressionDetail" = $1 WHERE "id" = 'PRIMARY'`, [wc.message]);
          await recordAnomaly(db, { kind: 'REGRESSION_DETECTED', severity: 'CRITICAL', message: wc.message! });
        }
        return fail(wc.code!, wc.message!);
      }
      const about = await DriveClient.about();
      const free = about.limit === null ? null : about.limit - about.usage;
      out.quota = { limit: about.limit, usage: about.usage, free };
      await db.query(`UPDATE "BackupState" SET "lastQuotaBytesFree" = $1, "lastQuotaCheckedAt" = $2 WHERE "id" = 'PRIMARY'`, [free, ts()]);
      if (free !== null && free < backupConfig.quotaMinFreeBytes) {
        return fail('DRIVE_QUOTA_LOW', `Google Drive has only ${Math.round(free / 1048576)} MB free (minimum ${Math.round(backupConfig.quotaMinFreeBytes / 1048576)} MB).`);
      }
      return { ...out, ok: true };
    });
  } catch (err) {
    if (err instanceof BackupError) return fail(err.code, err.message);
    if (err instanceof DriveError) return fail(err.kind === 'AUTH' ? 'DRIVE_REAUTH_REQUIRED' : 'DRIVE_UNAVAILABLE', err.message);
    return fail('PREFLIGHT_ERROR', errText(err));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Enable / disable / rotation
// ---------------------------------------------------------------------------------------------------------------
export interface Actor { userId: string; userEmail: string; userRole: string; ipAddress?: string; userAgent?: string }

async function audit(actor: Actor | null, action: string, details: string, entityId?: string) {
  await AuditService.record({
    action, entityType: 'BACKUP', entityId, userId: actor?.userId, userEmail: actor?.userEmail, userRole: actor?.userRole,
    ipAddress: actor?.ipAddress, userAgent: actor?.userAgent, details,
  });
}

export async function enableBackups(actor: Actor): Promise<void> {
  const pf = await preflight({ requireEnabled: false, checkDrive: false });
  if (!pf.ok) throw new BackupError(pf.code!, pf.message!);
  const identity = pf.identity!;
  const state = pf.state!;
  if (state.boundIdentityHash && state.boundIdentityHash !== identity.hash) {
    throw new BackupError('IDENTITY_MISMATCH', 'This database differs from the bound identity. Use controlled incarnation rotation.');
  }
  const root = await driveRoot();
  await withDb(async (db) => {
    const rc = await checkRootUnchanged(db, root.rootFolderId);
    if (!rc.ok) throw new BackupError(rc.code!, rc.message!);
    await assertRootNotInUse(db, root.rootFolderId);
  });
  const w = await readWitness();
  const wc = await withDb((db) => checkWitness(db, state, identity, w));
  if (!wc.ok) throw new BackupError(wc.code!, wc.message!);
  await ensureTopFolders({ verified: new Map() }, root.rootFolderId, identity.hash!, state.incarnationId);
  await withDb((db) => db.query(
    `UPDATE "BackupState" SET "enabled" = true, "enabledAt" = COALESCE("enabledAt", $1), "environment" = $2,
            "boundIdentityHash" = $3, "boundIdentityLabel" = $4, "boundAt" = COALESCE("boundAt", $1),
            "boundByUserId" = COALESCE("boundByUserId", $5) WHERE "id" = 'PRIMARY'`,
    [ts(), backupEnvironment(), identity.hash, identity.label, actor.userId]
  ));
  await audit(actor, 'BACKUP_ENABLED', `Google Drive backups enabled (${backupEnvironment()}, identity ${identity.hash}).`);
}

export async function disableBackups(actor: Actor): Promise<void> {
  await withDb((db) => db.query(`UPDATE "BackupState" SET "enabled" = false WHERE "id" = 'PRIMARY'`));
  await audit(actor, 'BACKUP_DISABLED', 'Google Drive backups disabled.');
}

export const ROTATION_PHRASE = 'ROTATE INCARNATION';

/**
 * Controlled incarnation rotation. Required after a Neon restore, branch/clone promotion or rebuild, and whenever a
 * regression or identity change is detected. New generations start above everything seen in the DB and on Drive.
 */
export async function rotateIncarnation(actor: Actor, reason: string, confirm: string): Promise<{ incarnationId: string; seq: number; generationFloor: number }> {
  if (confirm !== ROTATION_PHRASE) throw new BackupError('CONFIRMATION_REQUIRED', `Type "${ROTATION_PHRASE}" to confirm.`, 400);
  if (!reason || reason.trim().length < 10) throw new BackupError('REASON_REQUIRED', 'Give a reason of at least 10 characters.', 400);
  const pf = await preflight({ requireEnabled: false, checkDrive: false });
  const identity = pf.identity;
  if (!identity?.hash) throw new BackupError(pf.code || 'IDENTITY_UNVERIFIABLE', pf.message || 'Database identity cannot be verified.');
  const idc = checkIdentity(identity, null, false);
  if (!idc.ok) throw new BackupError(idc.code!, idc.message!);

  let witness: Witness | null = null;
  try {
    await driveRoot();
    witness = await readWitness();
  } catch {
    witness = null; // Drive unavailable: floor still covers the database's own history.
  }

  const result = await withTx(async (db) => {
    const state = await loadState(db, true);
    if (state.activeRunId) {
      const r = await db.query<Row>(`SELECT "status" FROM "BackupRun" WHERE "id" = $1`, [state.activeRunId]);
      if (r.rows[0] && ACTIVE_RUN.includes(r.rows[0].status)) throw new BackupError('RUN_ACTIVE', 'Abandon or finish the active run first.');
    }
    const newId = crypto.randomUUID();
    const seq = state.incarnationSeq + 1;
    const floor = Math.max(toNum(state.lastGeneration), toNum(state.generationFloor), witness?.maxGen || 0) + 1;
    await db.query(
      `INSERT INTO "BackupIncarnation" ("id", "seq", "predecessorId", "reason", "identityHash", "generationFloor", "createdByUserId", "createdAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [newId, seq, state.incarnationId, `${reason.trim().slice(0, 900)}${witness?.incarnation && witness.incarnation !== state.incarnationId ? ` [drive witness incarnation ${witness.incarnation}]` : ''}`,
        identity.hash, floor, actor.userId, ts()]
    );
    // The Drive witness incarnation (possibly from a "lost future") becomes a recorded predecessor as well.
    if (witness?.incarnation && witness.incarnation !== state.incarnationId) {
      const known = await db.query(`SELECT 1 FROM "BackupIncarnation" WHERE "id" = $1`, [witness.incarnation]);
      if (!known.rowCount) {
        // Never invent its sequence: record it below the new one with a negative marker sequence.
        await db.query(
          `INSERT INTO "BackupIncarnation" ("id", "seq", "predecessorId", "reason", "generationFloor", "createdByUserId", "createdAt")
           VALUES ($1, -$2, NULL, 'Observed on Drive during rotation (foreign/lost lineage); recorded so it is recognised as superseded.', 0, $3, $4)`,
          [witness.incarnation, seq, actor.userId, ts()]
        );
      }
    }
    await db.query(
      `UPDATE "BackupState" SET "incarnationId" = $1, "incarnationSeq" = $2, "generationFloor" = $3::bigint, "lastCaptureXmax" = 0,
              "lastGeneration" = GREATEST("lastGeneration", $3::bigint - 1),
              "regressionDetected" = false, "regressionDetail" = NULL, "boundIdentityHash" = $4, "boundIdentityLabel" = $5, "boundAt" = $6,
              "boundByUserId" = $7, "activeRunId" = NULL
        WHERE "id" = 'PRIMARY'`,
      [newId, seq, floor, identity.hash, identity.label, ts(), actor.userId]
    );
    await db.query(`UPDATE "BackupAnomaly" SET "status" = 'RESOLVED', "decision" = 'ROTATED', "resolvedByUserId" = $1, "resolvedAt" = $2
                     WHERE "status" = 'OPEN' AND "kind" = 'REGRESSION_DETECTED'`, [actor.userId, ts()]);
    return { incarnationId: newId, seq, generationFloor: floor };
  });

  // Re-stamp the Drive witness with the new identity/incarnation (metadata only; no backup content changes).
  if (witness?.folderId) {
    try {
      const state = await withDb((db) => loadState(db));
      await DriveClient.updateMetadata(witness.folderId, {
        appProperties: { jbDbIdentity: identity.hash, jbIncarnation: state.incarnationId, jbMaxGen: String(result.generationFloor - 1), jbMaxXid: '0' },
      });
    } catch {
      // Next successful run updates it.
    }
  }
  await audit(actor, 'BACKUP_INCARNATION_ROTATED', `Incarnation rotated to #${result.seq} (floor ${result.generationFloor}). Reason: ${reason.trim().slice(0, 300)}`, result.incarnationId);
  return result;
}

// ---------------------------------------------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------------------------------------------
export interface StartOptions {
  runType: 'SCHEDULED' | 'MANUAL';
  triggeredBy: 'AUTOMATION' | 'ADMIN';
  userId?: string | null;
  backupDate: string | null;
}

async function recordFailedRun(opts: StartOptions, code: string, message: string): Promise<string> {
  const id = crypto.randomUUID();
  await withDb((db) => db.query(
    `INSERT INTO "BackupRun" ("id", "runType", "triggeredBy", "triggeredByUserId", "backupDate", "status", "errorCode", "errorMessage",
            "startedAt", "finishedAt", "createdAt", "updatedAt")
     VALUES ($1,$2,$3,$4,$5::date,'FAILED',$6,$7,$8,$8,$8,$8)`,
    [id, opts.runType, opts.triggeredBy, opts.userId ?? null, opts.backupDate, code, message.slice(0, 1000), ts()]
  ));
  return id;
}

/** Starts a run (or returns the already-active one). Captures the snapshot before returning. */
export async function startRun(opts: StartOptions): Promise<{ runId: string; created: boolean; status: string; errorCode?: string; message?: string }> {
  const pf = await preflight({ requireEnabled: true, checkDrive: true });
  if (!pf.ok) {
    const runId = await recordFailedRun(opts, pf.code!, pf.message!);
    return { runId, created: true, status: 'FAILED', errorCode: pf.code!, message: pf.message! };
  }

  const claim = await withTx(async (db) => {
    const state = await loadState(db, true);
    if (state.activeRunId) {
      const r = (await db.query<Row>(`SELECT * FROM "BackupRun" WHERE "id" = $1`, [state.activeRunId])).rows[0];
      const stuckCapture = r && r.status === 'CAPTURING' && Date.now() - new Date(r.startedAt).getTime() > 15 * 60_000;
      if (r && ACTIVE_RUN.includes(r.status) && !stuckCapture) return { runId: String(r.id), created: false, status: String(r.status) };
      if (stuckCapture) {
        await db.query(`UPDATE "BackupRun" SET "status" = 'FAILED', "errorCode" = 'CAPTURE_INTERRUPTED', "errorMessage" = 'Snapshot capture did not finish (server restart?).', "finishedAt" = $2 WHERE "id" = $1`, [r.id, ts()]);
      }
    }
    const runId = crypto.randomUUID();
    await db.query(
      `INSERT INTO "BackupRun" ("id", "runType", "triggeredBy", "triggeredByUserId", "backupDate", "status", "phase", "incarnationId", "startedAt", "createdAt", "updatedAt")
       VALUES ($1,$2,$3,$4,$5::date,'CAPTURING','CAPTURING',$6,$7,$7,$7)`,
      [runId, opts.runType, opts.triggeredBy, opts.userId ?? null, opts.backupDate, state.incarnationId, ts()]
    );
    await db.query(`UPDATE "BackupState" SET "activeRunId" = $1 WHERE "id" = 'PRIMARY'`, [runId]);
    return { runId, created: true, status: 'CAPTURING' };
  });
  if (!claim.created) return claim;

  try {
    await captureSnapshot({ runId: claim.runId, backupDate: opts.backupDate });
  } catch (err) {
    const code = err instanceof SecretDetectedError ? 'SECRET_DETECTED' : 'CAPTURE_FAILED';
    await withDb(async (db) => {
      await db.query(`UPDATE "BackupRun" SET "status" = 'FAILED', "errorCode" = $2, "errorMessage" = $3, "finishedAt" = $4, "updatedAt" = $4 WHERE "id" = $1`,
        [claim.runId, code, errText(err), ts()]);
      await db.query(`UPDATE "BackupState" SET "activeRunId" = NULL WHERE "id" = 'PRIMARY' AND "activeRunId" = $1`, [claim.runId]);
      if (code === 'SECRET_DETECTED') {
        await recordAnomaly(db, { kind: 'SECRET_DETECTED', severity: 'CRITICAL', runId: claim.runId, message: errText(err) });
      }
    });
    return { runId: claim.runId, created: true, status: 'FAILED', errorCode: code, message: errText(err) };
  }
  return { runId: claim.runId, created: true, status: 'RUNNING' };
}

/** A manual run claims today's daily only when today's 02:00 IST slot has passed without a daily backup. */
export function manualBackupDate(now = new Date()): string | null {
  return istMinutes(now) >= SCHEDULED_MINUTE_IST ? istDate(now) : null;
}

interface Ctx {
  runId: string;
  token: string;
  owner: string;
  deadline: number;
  cache: FolderCache;
  rootFolderId: string;
  identityHash: string;
  state: BackupStateRow;
  folders: { projects: string; daily: string };
}

async function acquireLease(runId: string, owner: string): Promise<string | null> {
  return withDb(async (db) => {
    const now = new Date();
    const r = await db.query<{ t: string }>(
      `UPDATE "BackupRun" SET "leaseToken" = "leaseToken" + 1, "leaseOwner" = $2, "leaseExpiresAt" = $3, "lastHeartbeatAt" = $4, "updatedAt" = $4
        WHERE "id" = $1 AND "status" IN ('RUNNING', 'FINALIZING') AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < $4)
        RETURNING "leaseToken"::text AS t`,
      [runId, owner, ts(new Date(now.getTime() + backupConfig.leaseMs)), ts(now)]
    );
    return r.rows[0]?.t ?? null;
  });
}

async function renewLease(ctx: Ctx): Promise<void> {
  const r = await withDb((db) => db.query(
    `UPDATE "BackupRun" SET "leaseExpiresAt" = $3, "lastHeartbeatAt" = $4 WHERE "id" = $1 AND "leaseToken" = $2::bigint`,
    [ctx.runId, ctx.token, ts(new Date(Date.now() + backupConfig.leaseMs)), ts()]
  ));
  if (r.rowCount !== 1) throw new FenceLostError();
}

/** Locks the run row (shared) and checks the fencing token, so a takeover cannot interleave with this transaction. */
async function assertFence(db: Db, ctx: Ctx): Promise<void> {
  const r = await db.query<{ t: string }>(`SELECT "leaseToken"::text AS t FROM "BackupRun" WHERE "id" = $1 FOR SHARE`, [ctx.runId]);
  if (r.rows[0]?.t !== ctx.token) throw new FenceLostError();
}

async function fencedTx<T>(ctx: Ctx, fn: (db: Db) => Promise<T>): Promise<T> {
  return withTx(async (db) => {
    await assertFence(db, ctx);
    return fn(db);
  });
}

async function setItem(ctx: Ctx, itemId: string, patch: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(patch);
  const sets = keys.map((k, i) => `"${k}" = $${i + 2}`).join(', ');
  await fencedTx(ctx, (db) => db.query(`UPDATE "BackupRunItem" SET ${sets}, "updatedAt" = $${keys.length + 2} WHERE "id" = $1`,
    [itemId, ...keys.map((k) => patch[k]), ts()]));
}

async function finishItem(ctx: Ctx, item: Row, status: string, note?: string): Promise<void> {
  await setItem(ctx, item.id, { status, finishedAt: ts(), lastError: note ?? null, lastErrorCode: null });
}

function backoffMs(attempts: number): number {
  return Math.min(120_000, backupConfig.retryBaseMs * 2 ** Math.max(0, attempts - 1));
}

async function nextItem(runId: string): Promise<{ item: Row | null; waiting: boolean }> {
  return withDb(async (db) => {
    const { rows } = await db.query<Row>(
      `SELECT * FROM "BackupRunItem" WHERE "runId" = $1 AND "status" = ANY($2::text[]) AND "attempts" < $3
        ORDER BY CASE "itemKind" WHEN 'DAILY' THEN 0 WHEN 'DELETED_PROJECT' THEN 1 ELSE 2 END, "artifactKey"`,
      [runId, ITEM_WORKABLE, backupConfig.maxItemAttempts]
    );
    const now = Date.now();
    for (const r of rows) {
      if (r.attempts === 0 || now - new Date(r.updatedAt).getTime() >= backoffMs(r.attempts)) return { item: r, waiting: false };
    }
    return { item: null, waiting: rows.length > 0 };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Upload intents
// ---------------------------------------------------------------------------------------------------------------
interface Staged { content: string; sha256: string; md5: string; bytes: number; dataSha256: string }

function appProps(kind: ArtifactKind, intentId: string, generation: number, a: Staged, ctx: Ctx, projectId?: string | null): Record<string, string> {
  const p: Record<string, string> = {
    jbApp: APP_TAG, jbKind: kind, jbIntentId: intentId, jbGeneration: String(generation), jbIncarnation: ctx.state.incarnationId,
    jbSha256: a.sha256, jbMd5: a.md5, jbDbId: ctx.identityHash,
  };
  if (projectId) p.jbProjectId = projectId;
  return p;
}

async function createIntent(ctx: Ctx, item: Row, op: 'CREATE' | 'UPDATE', fileId: string, parentId: string, fileName: string, a: Staged, generation: number): Promise<Row> {
  const id = crypto.randomUUID();
  await fencedTx(ctx, async (db) => {
    await db.query(
      `INSERT INTO "BackupUploadIntent" ("id", "runId", "runItemId", "fenceToken", "artifactKind", "operation", "driveFileId", "parentFolderId",
              "fileName", "generation", "artifactSha256", "artifactMd5", "sizeBytes", "state", "sentAt", "createdAt", "updatedAt")
       VALUES ($1,$2,$3,$4::bigint,$5,$6,$7,$8,$9,$10,$11,$12,$13,'SENT',$14,$14,$14)`,
      [id, ctx.runId, item.id, ctx.token, item.itemKind, op, fileId, parentId, fileName, generation, a.sha256, a.md5, a.bytes, ts()]
    );
    await db.query(`UPDATE "BackupRunItem" SET "intentId" = $2, "driveFileId" = $3, "status" = 'IN_PROGRESS', "startedAt" = COALESCE("startedAt", $4), "updatedAt" = $4 WHERE "id" = $1`,
      [item.id, id, fileId, ts()]);
  });
  return (await withDb((db) => db.query<Row>(`SELECT * FROM "BackupUploadIntent" WHERE "id" = $1`, [id]))).rows[0];
}

async function setIntent(intentId: string, patch: Record<string, unknown>) {
  const keys = Object.keys(patch);
  await withDb((db) => db.query(
    `UPDATE "BackupUploadIntent" SET ${keys.map((k, i) => `"${k}" = $${i + 2}`).join(', ')}, "updatedAt" = $${keys.length + 2} WHERE "id" = $1`,
    [intentId, ...keys.map((k) => patch[k]), ts()]
  ));
}

/** Sends a write exactly once. Ambiguous outcomes leave the intent AMBIGUOUS for reconciliation. */
async function sendIntent(ctx: Ctx, intent: Row, a: Staged, props: Record<string, string>): Promise<void> {
  await renewLease(ctx); // fence check immediately before the request leaves this process
  try {
    const content = Buffer.from(a.content, 'utf8');
    const res = intent.operation === 'CREATE'
      ? await DriveClient.createFile({ id: intent.driveFileId, name: intent.fileName, parentId: intent.parentFolderId, content, appProperties: props })
      : await DriveClient.updateFile({ id: intent.driveFileId, content, appProperties: props });
    await setIntent(intent.id, { state: 'CONFIRMED', httpStatus: 200, responseMd5: res?.md5Checksum ?? null, responseRevisionId: res?.headRevisionId ?? null });
  } catch (err) {
    if (err instanceof DriveError && err.kind === 'CONFLICT') {
      await setIntent(intent.id, { state: 'AMBIGUOUS', httpStatus: err.status, error: 'file id already exists' });
      return; // verification decides whether the existing file is this intent
    }
    if (err instanceof DriveError && err.kind === 'AMBIGUOUS') {
      await setIntent(intent.id, { state: 'AMBIGUOUS', httpStatus: err.status, error: err.message });
      throw new ItemDeferred('UPLOAD_AMBIGUOUS', `Upload outcome unknown (${err.message}); will reconcile.`);
    }
    await setIntent(intent.id, { state: 'NOT_APPLIED', httpStatus: (err as DriveError)?.status ?? null, error: errText(err), resolvedAt: ts() });
    throw err;
  }
}

/** Resolves the item's last unresolved intent against Drive. Returns the landed file and intent, or null. */
async function reconcileLastIntent(item: Row): Promise<{ file: DriveFile; intent: Row } | null> {
  const intent = (await withDb((db) => db.query<Row>(
    `SELECT * FROM "BackupUploadIntent" WHERE "runItemId" = $1 AND "state" IN ('SENT', 'AMBIGUOUS', 'CONFIRMED') ORDER BY "createdAt" DESC LIMIT 1`,
    [item.id]
  ))).rows[0];
  if (!intent) return null;
  const f = await DriveClient.getFile(intent.driveFileId);
  if (f && f.appProperties?.jbIntentId === intent.id) {
    if (intent.state !== 'CONFIRMED') await setIntent(intent.id, { state: 'CONFIRMED' });
    return { file: f, intent };
  }
  await setIntent(intent.id, { state: 'NOT_APPLIED', resolvedAt: ts(), error: f ? 'a different write is current on Drive' : 'file not present' });
  return null;
}

async function findOwnIntent(intentId: string | undefined): Promise<Row | null> {
  if (!intentId) return null;
  return (await withDb((db) => db.query<Row>(`SELECT * FROM "BackupUploadIntent" WHERE "id" = $1`, [intentId]))).rows[0] || null;
}

/** Full verification of a landed upload. Throws ItemDeferred/ItemFailedPermanently on problems. */
async function verifyLanded(intent: Row, folderId: string, kind: ArtifactKind, projectId: string | null): Promise<DriveFile> {
  const f = await DriveClient.getFile(intent.driveFileId);
  const problems: string[] = [];
  if (!f) throw new ItemDeferred('VERIFY_NOT_VISIBLE', 'Uploaded file is not visible yet.');
  if (f.trashed) problems.push('file is trashed');
  if (!(f.parents || []).includes(folderId)) problems.push('wrong parent folder');
  if (f.name !== intent.fileName) problems.push('wrong file name');
  if (f.size !== undefined && Number(f.size) !== intent.sizeBytes) problems.push('size mismatch');
  if (f.md5Checksum && f.md5Checksum !== intent.artifactMd5) problems.push('md5 mismatch');
  if (f.sha256Checksum && f.sha256Checksum !== intent.artifactSha256) problems.push('sha256Checksum mismatch');
  if (f.appProperties?.jbIntentId !== intent.id) {
    throw new ItemDeferred('VERIFY_SUPERSEDED_WRITE', 'Another write is current on Drive; re-checking.');
  }
  if (!problems.length) {
    const buf = await DriveClient.download(intent.driveFileId);
    if (sha256Hex(buf) !== intent.artifactSha256) problems.push('downloaded sha256 mismatch');
    else {
      const v = verifyArtifactContent(buf.toString('utf8'), { kind, generation: toNum(intent.generation), projectId, sha256: intent.artifactSha256 });
      problems.push(...v.problems);
    }
  }
  if (problems.length) {
    await setIntent(intent.id, { state: 'MISMATCH', error: problems.join('; '), resolvedAt: ts() });
    throw new ItemDeferred('VERIFY_MISMATCH', `Verification failed: ${problems.join('; ')}`);
  }
  await setIntent(intent.id, { state: 'VERIFIED', resolvedAt: ts() });
  return f;
}

async function insertFileRecord(db: Db, ctx: Ctx, r: {
  kind: ArtifactKind; projectId: string | null; backupDate: string | null; file: DriveFile; intent: Row; dataSha256: string; generation: number;
}) {
  await db.query(
    `INSERT INTO "BackupFileRecord" ("id", "artifactKind", "projectId", "backupDate", "driveFileId", "parentFolderId", "fileName", "generation",
            "incarnationId", "artifactSha256", "artifactMd5", "sizeBytes", "dataSha256", "intentId", "runId", "headRevisionId", "verifiedAt", "createdAt")
     VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17)`,
    [crypto.randomUUID(), r.kind, r.projectId, r.backupDate, r.intent.driveFileId, r.intent.parentFolderId, r.intent.fileName, r.generation,
      ctx.state.incarnationId, r.intent.artifactSha256, r.intent.artifactMd5, r.intent.sizeBytes, r.dataSha256, r.intent.id, ctx.runId,
      r.file.headRevisionId ?? null, ts()]
  );
}

async function protectReadOnly(fileId: string) {
  try {
    await DriveClient.updateMetadata(fileId, { contentRestrictions: [{ readOnly: true, reason: 'Jothy Builder ERP immutable backup' }] });
  } catch {
    // Best effort: immutability is enforced by the system never writing to the file again.
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Item processors
// ---------------------------------------------------------------------------------------------------------------
async function projectState(pid: string): Promise<Row> {
  const r = (await withDb((db) => db.query<Row>(`SELECT * FROM "ProjectBackupState" WHERE "projectId" = $1`, [pid]))).rows[0];
  if (!r) throw new ItemFailedPermanently('PROJECT_STATE_MISSING', 'Project backup state is missing.');
  return r;
}

async function ensureProjectFolder(ctx: Ctx, st: Row): Promise<string> {
  const key = `project:${st.projectId}`;
  const id = await ensureFolder(ctx.cache, {
    key, name: safeFolderName(st.projectCode, st.projectName), parentId: ctx.folders.projects, projectId: st.projectId,
    props: { jbApp: APP_TAG, jbKind: 'PROJECT_FOLDER', jbProjectId: String(st.projectId) },
  });
  if (!st.folderKey) await withDb((db) => db.query(`UPDATE "ProjectBackupState" SET "folderKey" = $2 WHERE "projectId" = $1 AND "folderKey" IS NULL`, [st.projectId, key]));
  return id;
}

async function blockProject(ctx: Ctx, st: Row, kind: string, message: string, details: Row): Promise<never> {
  await withDb(async (db) => {
    await recordAnomaly(db, { kind, severity: 'ERROR', projectId: st.projectId, driveFileId: st.driveFileId, runId: ctx.runId, message, details });
    await db.query(`UPDATE "ProjectBackupState" SET "lastErrorCode" = $2, "lastError" = $3 WHERE "projectId" = $1`, [st.projectId, kind, message]);
  });
  throw new ItemBlocked(kind, message);
}

async function acceptProject(ctx: Ctx, item: Row, st: Row, intent: Row, file: DriveFile, dataSha256: string): Promise<void> {
  const gen = toNum(item.generation);
  const accepted = await fencedTx(ctx, async (db) => {
    const r = await db.query(
      `UPDATE "ProjectBackupState" SET "acceptedGeneration" = $2, "acceptedSnapshotId" = $3, "acceptedSha256" = $4, "acceptedMd5" = $5,
              "acceptedDataSha256" = $6, "acceptedIntentId" = $7, "acceptedIncarnationId" = $8, "acceptedAt" = $9,
              "confirmedGeneration" = GREATEST("confirmedGeneration", $2), "confirmedAt" = $9, "degraded" = false, "degradedReason" = NULL,
              "overwriteApprovedMd5" = NULL, "lastErrorCode" = NULL, "lastError" = NULL
        WHERE "projectId" = $1 AND "acceptedGeneration" < $2 AND "lifecycle" = 'ACTIVE'`,
      [st.projectId, gen, item.snapshotId, intent.artifactSha256, intent.artifactMd5, dataSha256, intent.id, ctx.state.incarnationId, ts()]
    );
    if (r.rowCount !== 1) return false;
    await insertFileRecord(db, ctx, { kind: 'PROJECT_DATA', projectId: st.projectId, backupDate: null, file, intent, dataSha256, generation: gen });
    await db.query(`UPDATE "BackupRunItem" SET "status" = 'VERIFIED', "finishedAt" = $2, "lastError" = NULL, "lastErrorCode" = NULL, "updatedAt" = $2 WHERE "id" = $1`, [item.id, ts()]);
    await db.query(
      `UPDATE "BackupRunItem" SET "status" = 'SUPERSEDED', "lastError" = 'A newer generation was accepted.', "updatedAt" = $3
        WHERE "itemKind" = 'PROJECT_DATA' AND "projectId" = $1 AND "generation" < $2 AND "status" NOT IN ('VERIFIED', 'UNCHANGED', 'SUPERSEDED', 'ABANDONED')`,
      [st.projectId, gen, ts()]
    );
    return true;
  });
  if (!accepted) {
    // CAS lost: a newer generation was accepted while this write was in flight, so Drive may now hold older
    // content. Final reconciliation re-writes the accepted generation.
    await withDb((db) => recordAnomaly(db, {
      kind: 'STALE_WRITE_DETECTED', severity: 'WARNING', projectId: st.projectId, driveFileId: st.driveFileId, runId: ctx.runId,
      message: `Generation ${gen} landed after a newer generation was accepted; reconciliation will restore the accepted version.`,
    }));
    await finishItem(ctx, item, 'SUPERSEDED', 'Stale write detected; repaired by reconciliation.');
  }
}

async function processProject(ctx: Ctx, item: Row): Promise<void> {
  const gen = toNum(item.generation);
  let st = await projectState(item.projectId);
  if (st.lifecycle !== 'ACTIVE') return finishItem(ctx, item, 'SUPERSEDED', 'Project was deleted after this snapshot.');
  if (toNum(st.acceptedGeneration) >= gen) return finishItem(ctx, item, 'SUPERSEDED', 'A newer or equal generation is already accepted.');
  const folderId = await ensureProjectFolder(ctx, st);

  const a = await withDb((db) => loadStagedArtifact(db, item.snapshotId, 'PROJECT_DATA', item.artifactKey));
  if (!a) throw new ItemFailedPermanently('SNAPSHOT_UNAVAILABLE', 'Staged snapshot for this generation is unavailable; a fresh capture is required.');

  const landed = await reconcileLastIntent(item);
  if (landed) {
    await verifyLanded(landed.intent, folderId, 'PROJECT_DATA', st.projectId);
    return acceptProject(ctx, item, st, landed.intent, landed.file, a.dataSha256);
  }

  // Unchanged data: re-verify the accepted Drive file instead of writing a new revision.
  if (st.driveFileId && toNum(st.acceptedGeneration) > 0 && st.acceptedDataSha256 === a.dataSha256) {
    const f = await DriveClient.getFile(st.driveFileId);
    if (f && !f.trashed && f.md5Checksum === st.acceptedMd5 && f.appProperties?.jbIntentId === st.acceptedIntentId && (f.parents || []).includes(folderId)) {
      await fencedTx(ctx, async (db) => {
        await db.query(`UPDATE "ProjectBackupState" SET "confirmedGeneration" = GREATEST("confirmedGeneration", $2), "confirmedAt" = $3 WHERE "projectId" = $1`, [st.projectId, gen, ts()]);
        await db.query(`UPDATE "BackupRunItem" SET "status" = 'UNCHANGED', "finishedAt" = $2, "updatedAt" = $2 WHERE "id" = $1`, [item.id, ts()]);
      });
      return;
    }
  }

  if (!st.driveFileId) {
    const [id] = await DriveClient.generateIds(1);
    await withDb((db) => db.query(`UPDATE "ProjectBackupState" SET "driveFileId" = $2 WHERE "projectId" = $1 AND "driveFileId" IS NULL`, [st.projectId, id]));
    st = await projectState(item.projectId);
  }
  const fileId = String(st.driveFileId);
  const existing = await DriveClient.getFile(fileId);
  let op: 'CREATE' | 'UPDATE' = 'CREATE';
  if (!existing) {
    if (toNum(st.acceptedGeneration) > 0) {
      await blockProject(ctx, st, 'FILE_MISSING', `${PROJECT_FILE_NAME} for ${st.projectCode} was removed from Google Drive. Choose RECREATE to write a new file.`, { fileId });
    }
  } else {
    const p = existing.appProperties || {};
    if (existing.trashed) await blockProject(ctx, st, 'FILE_TRASHED', `${PROJECT_FILE_NAME} for ${st.projectCode} is in the Drive trash. Restore it, or choose RECREATE.`, { fileId });
    if (!(existing.parents || []).includes(folderId)) await blockProject(ctx, st, 'FILE_MOVED', `${PROJECT_FILE_NAME} for ${st.projectCode} was moved out of its folder.`, { fileId });
    if (p.jbApp !== APP_TAG) await blockProject(ctx, st, 'UNKNOWN_FILE', `The Drive file reserved for ${st.projectCode} has unknown content; it will not be overwritten.`, { fileId });
    if (existing.md5Checksum !== p.jbMd5 && st.overwriteApprovedMd5 !== existing.md5Checksum) {
      await blockProject(ctx, st, 'MANUALLY_MODIFIED', `${PROJECT_FILE_NAME} for ${st.projectCode} was modified outside the ERP. Review it, then choose ALLOW_OVERWRITE (Drive keeps the edited version in its revision history).`,
        { fileId, md5: existing.md5Checksum });
    }
    const driveGen = Number(p.jbGeneration || 0);
    if (driveGen === gen && p.jbSha256 === a.sha256) {
      const own = await findOwnIntent(p.jbIntentId);
      if (own) {
        await verifyLanded(own, folderId, 'PROJECT_DATA', st.projectId);
        return acceptProject(ctx, item, st, own, existing, a.dataSha256);
      }
    }
    if (driveGen > gen && existing.md5Checksum === p.jbMd5) {
      return finishItem(ctx, item, 'SUPERSEDED', `Drive already holds newer generation ${driveGen}.`);
    }
    if (toNum(st.acceptedGeneration) > 0 && driveGen < toNum(st.acceptedGeneration)) {
      await withDb((db) => recordAnomaly(db, { kind: 'STALE_WRITE_REPAIRED', severity: 'INFO', status: 'RESOLVED', projectId: st.projectId, runId: ctx.runId,
        driveFileId: fileId, message: `${PROJECT_FILE_NAME} for ${st.projectCode} held stale generation ${driveGen} (accepted ${st.acceptedGeneration}); overwritten with generation ${gen}.` }));
    }
    op = 'UPDATE';
  }

  const intent = await createIntent(ctx, item, op, fileId, folderId, PROJECT_FILE_NAME, a, gen);
  await sendIntent(ctx, intent, a, appProps('PROJECT_DATA', intent.id, gen, a, ctx, st.projectId));
  const f = await verifyLanded(intent, folderId, 'PROJECT_DATA', st.projectId);
  await acceptProject(ctx, item, st, intent, f, a.dataSha256);
}

async function dailyRow(date: string): Promise<Row | null> {
  return (await withDb((db) => db.query<Row>(`SELECT *, "backupDate"::text AS "dateText" FROM "DailyBackup" WHERE "backupDate" = $1::date`, [date]))).rows[0] || null;
}

async function processDaily(ctx: Ctx, item: Row): Promise<void> {
  const date = String(item.artifactKey).slice('daily:'.length);
  let d = await dailyRow(date);
  if (!d) throw new ItemFailedPermanently('DAILY_ROW_MISSING', `Daily backup row ${date} is missing.`);
  if (d.status === 'VERIFIED') return finishItem(ctx, item, 'VERIFIED');
  if (d.status === 'ABANDONED') return finishItem(ctx, item, 'ABANDONED', 'Daily backup was abandoned.');
  if (d.snapshotId !== item.snapshotId) throw new ItemFailedPermanently('DAILY_SNAPSHOT_MISMATCH', 'Daily backup is bound to a different snapshot.');

  const a = await withDb((db) => loadStagedArtifact(db, item.snapshotId, 'DAILY', item.artifactKey));
  if (!a) {
    await withDb((db) => db.query(`UPDATE "DailyBackup" SET "status" = 'FAILED', "lastErrorCode" = 'SNAPSHOT_UNAVAILABLE', "lastError" = 'Original snapshot is unavailable; the daily backup cannot be completed truthfully.' WHERE "backupDate" = $1::date`, [date]));
    throw new ItemFailedPermanently('SNAPSHOT_UNAVAILABLE', 'The original snapshot for this daily backup is unavailable.');
  }
  const [year, month] = date.split('-');
  const yearId = await ensureFolder(ctx.cache, { key: `daily-year:${year}`, name: year, parentId: ctx.folders.daily, props: { jbApp: APP_TAG, jbKind: 'DAILY_YEAR' } });
  const monthId = await ensureFolder(ctx.cache, { key: `daily-month:${year}-${month}`, name: month, parentId: yearId, props: { jbApp: APP_TAG, jbKind: 'DAILY_MONTH' } });
  const gen = toNum(item.generation);

  let landed = await reconcileLastIntent(item);
  if (!landed) {
    if (!d.driveFileId) {
      const [id] = await DriveClient.generateIds(1);
      await withDb((db) => db.query(`UPDATE "DailyBackup" SET "driveFileId" = $2 WHERE "backupDate" = $1::date AND "driveFileId" IS NULL`, [date, id]));
      d = (await dailyRow(date))!;
    }
    const existing = await DriveClient.getFile(String(d.driveFileId));
    if (existing) {
      const p = existing.appProperties || {};
      const own = p.jbApp === APP_TAG && p.jbSha256 === a.sha256 ? await findOwnIntent(p.jbIntentId) : null;
      if (!own) {
        await withDb((db) => recordAnomaly(db, { kind: 'UNKNOWN_FILE', severity: 'ERROR', backupDate: date, driveFileId: existing.id, runId: ctx.runId,
          message: `The Drive file reserved for daily backup ${date} has unexpected content; it will not be overwritten.` }));
        throw new ItemBlocked('UNKNOWN_FILE', 'Reserved daily file has unexpected content.');
      }
      landed = { file: existing, intent: own };
    } else {
      const dupes = await DriveClient.listChildren(monthId, `name = '${date}.json'`);
      if (dupes.some((f) => f.id !== d!.driveFileId)) {
        await withDb((db) => recordAnomaly(db, { kind: 'DUPLICATE_NAME', severity: 'WARNING', backupDate: date, runId: ctx.runId,
          message: `Another file named ${date}.json already exists in the month folder. It was left untouched; the verified backup is recorded by file id.`,
          details: { otherFileIds: dupes.map((f) => f.id) } }));
      }
      const intent = await createIntent(ctx, item, 'CREATE', String(d.driveFileId), monthId, `${date}.json`, a, gen);
      await withDb((db) => db.query(`UPDATE "DailyBackup" SET "attempts" = "attempts" + 1, "status" = 'UPLOADING' WHERE "backupDate" = $1::date`, [date]));
      await sendIntent(ctx, intent, a, appProps('DAILY', intent.id, gen, a, ctx));
      landed = { file: (await DriveClient.getFile(intent.driveFileId))!, intent };
    }
  }
  const f = await verifyLanded(landed.intent, monthId, 'DAILY', null);
  await fencedTx(ctx, async (db) => {
    await db.query(
      `UPDATE "DailyBackup" SET "status" = 'VERIFIED', "verifiedAt" = $2, "artifactSha256" = $3, "artifactMd5" = $4, "sizeBytes" = $5,
              "lastError" = NULL, "lastErrorCode" = NULL WHERE "backupDate" = $1::date AND "status" <> 'VERIFIED'`,
      [date, ts(), landed!.intent.artifactSha256, landed!.intent.artifactMd5, landed!.intent.sizeBytes]
    );
    await insertFileRecord(db, ctx, { kind: 'DAILY', projectId: null, backupDate: date, file: f, intent: landed!.intent, dataSha256: a.dataSha256, generation: gen });
    await db.query(`UPDATE "BackupRunItem" SET "status" = 'VERIFIED', "finishedAt" = $2, "lastError" = NULL, "updatedAt" = $2 WHERE "id" = $1`, [item.id, ts()]);
  });
  await protectReadOnly(f.id);
}

async function processDeleted(ctx: Ctx, item: Row): Promise<void> {
  let st = await projectState(item.projectId);
  if (st.lifecycle === 'DELETED_RECORDED') return finishItem(ctx, item, 'VERIFIED', 'Deleted-project record already verified.');
  const a = await withDb((db) => loadStagedArtifact(db, item.snapshotId, 'DELETED_PROJECT', item.artifactKey));
  if (!a) throw new ItemFailedPermanently('SNAPSHOT_UNAVAILABLE', 'Staged deleted-project record is unavailable; the next run rebuilds it.');
  const folderId = await ensureProjectFolder(ctx, st);
  const gen = toNum(item.generation);

  let landed = await reconcileLastIntent(item);
  if (!landed) {
    if (!st.deletedRecordFileId) {
      const [id] = await DriveClient.generateIds(1);
      await withDb((db) => db.query(`UPDATE "ProjectBackupState" SET "deletedRecordFileId" = $2 WHERE "projectId" = $1 AND "deletedRecordFileId" IS NULL`, [st.projectId, id]));
      st = await projectState(item.projectId);
    }
    const existing = await DriveClient.getFile(String(st.deletedRecordFileId));
    if (existing) {
      // An earlier attempt landed (possibly with an earlier build of the record). Exactly one record: adopt it.
      const p = existing.appProperties || {};
      const own = p.jbApp === APP_TAG && p.jbKind === 'DELETED_PROJECT' && existing.md5Checksum === p.jbMd5 ? await findOwnIntent(p.jbIntentId) : null;
      if (!own) {
        await blockProject(ctx, st, 'UNKNOWN_FILE', `The reserved ${DELETED_PROJECT_FILE_NAME} for ${st.projectCode} has unexpected content; it will not be overwritten.`, { fileId: existing.id });
      }
      landed = { file: existing, intent: own! };
    } else {
      const intent = await createIntent(ctx, item, 'CREATE', String(st.deletedRecordFileId), folderId, DELETED_PROJECT_FILE_NAME, a, gen);
      await sendIntent(ctx, intent, a, appProps('DELETED_PROJECT', intent.id, gen, a, ctx, st.projectId));
      landed = { file: (await DriveClient.getFile(intent.driveFileId))!, intent };
    }
  }
  const f = await verifyLanded(landed.intent, folderId, 'DELETED_PROJECT', st.projectId);
  await fencedTx(ctx, async (db) => {
    await db.query(`UPDATE "ProjectBackupState" SET "lifecycle" = 'DELETED_RECORDED', "deletedRecordVerifiedAt" = $2, "lastError" = NULL, "lastErrorCode" = NULL
                     WHERE "projectId" = $1 AND "lifecycle" = 'DELETED_PENDING_RECORD'`, [st.projectId, ts()]);
    await insertFileRecord(db, ctx, { kind: 'DELETED_PROJECT', projectId: st.projectId, backupDate: null, file: f, intent: landed!.intent, dataSha256: a.dataSha256, generation: toNum(landed!.intent.generation) });
    await db.query(`UPDATE "BackupRunItem" SET "status" = 'VERIFIED', "finishedAt" = $2, "lastError" = NULL, "updatedAt" = $2 WHERE "id" = $1`, [item.id, ts()]);
    await db.query(`UPDATE "BackupRunItem" SET "status" = 'SUPERSEDED', "updatedAt" = $3 WHERE "itemKind" = 'DELETED_PROJECT' AND "projectId" = $1 AND "id" <> $2
                     AND "status" NOT IN ('VERIFIED', 'UNCHANGED', 'SUPERSEDED', 'ABANDONED')`, [st.projectId, item.id, ts()]);
  });
  await protectReadOnly(f.id);
}

async function processItem(ctx: Ctx, item: Row): Promise<void> {
  try {
    if (item.itemKind === 'PROJECT_DATA') await processProject(ctx, item);
    else if (item.itemKind === 'DAILY') await processDaily(ctx, item);
    else if (item.itemKind === 'DELETED_PROJECT') await processDeleted(ctx, item);
    else await finishItem(ctx, item, 'SUPERSEDED', `Unknown item kind ${item.itemKind}`);
  } catch (err) {
    if (err instanceof FenceLostError) throw err;
    if (err instanceof DriveError && err.kind === 'AUTH') throw new BackupError('DRIVE_REAUTH_REQUIRED', err.message);
    const attempts = Number(item.attempts) + 1;
    if (err instanceof ItemBlocked) {
      await setItem(ctx, item.id, { status: 'BLOCKED', lastErrorCode: err.code, lastError: err.message });
      return;
    }
    const permanent = err instanceof ItemFailedPermanently || attempts >= backupConfig.maxItemAttempts;
    const code = (err as any)?.code || (err instanceof DriveError ? `DRIVE_${err.kind}` : 'ERROR');
    const status = permanent ? 'FAILED' : err instanceof ItemDeferred && /AMBIGUOUS/.test(code) ? 'AMBIGUOUS' : 'PENDING';
    await setItem(ctx, item.id, { status, attempts: permanent ? Math.max(attempts, backupConfig.maxItemAttempts) : attempts, lastErrorCode: String(code).slice(0, 80), lastError: errText(err) });
    if (permanent && item.itemKind === 'DAILY') {
      await withDb((db) => db.query(`UPDATE "DailyBackup" SET "status" = 'FAILED', "lastErrorCode" = COALESCE("lastErrorCode", $2), "lastError" = $3
                                      WHERE "backupDate" = $1::date AND "status" NOT IN ('VERIFIED', 'ABANDONED')`,
        [String(item.artifactKey).slice(6), String(code).slice(0, 80), errText(err)]));
    }
    if (permanent && item.projectId) {
      await withDb((db) => db.query(`UPDATE "ProjectBackupState" SET "lastErrorCode" = $2, "lastError" = $3 WHERE "projectId" = $1`, [item.projectId, String(code).slice(0, 80), errText(err)]));
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Finalization: reconciliation, witness, status, retention
// ---------------------------------------------------------------------------------------------------------------
async function repairProject(ctx: Ctx, st: Row): Promise<void> {
  const a = await withDb((db) => loadStagedArtifact(db, st.acceptedSnapshotId, 'PROJECT_DATA', st.projectId));
  if (!a || a.sha256 !== st.acceptedSha256) {
    await withDb((db) => recordAnomaly(db, { kind: 'REPAIR_IMPOSSIBLE', severity: 'ERROR', projectId: st.projectId, runId: ctx.runId,
      message: `Drive does not hold the accepted generation for ${st.projectCode} and the retained copy is unavailable. The next capture will write a fresh generation.` }));
    return;
  }
  const folderId = await ensureProjectFolder(ctx, st);
  const itemId = crypto.randomUUID();
  await fencedTx(ctx, (db) => db.query(
    `INSERT INTO "BackupRunItem" ("id", "runId", "snapshotId", "itemKind", "artifactKey", "projectId", "generation", "artifactSha256", "dataSha256", "status", "createdAt", "updatedAt")
     VALUES ($1,$2,$3,'REPAIR',$4,$5,$6,$7,$8,'IN_PROGRESS',$9,$9) ON CONFLICT ("runId", "itemKind", "artifactKey") DO NOTHING`,
    [itemId, ctx.runId, st.acceptedSnapshotId, st.projectId, st.projectId, st.acceptedGeneration, a.sha256, a.dataSha256, ts()]
  ));
  const item = (await withDb((db) => db.query<Row>(`SELECT * FROM "BackupRunItem" WHERE "runId" = $1 AND "itemKind" = 'REPAIR' AND "artifactKey" = $2`, [ctx.runId, st.projectId]))).rows[0];
  const gen = toNum(st.acceptedGeneration);
  const intent = await createIntent(ctx, item, 'UPDATE', String(st.driveFileId), folderId, PROJECT_FILE_NAME, a, gen);
  await sendIntent(ctx, intent, a, appProps('PROJECT_DATA', intent.id, gen, a, ctx, st.projectId));
  const f = await verifyLanded(intent, folderId, 'PROJECT_DATA', st.projectId);
  await fencedTx(ctx, async (db) => {
    await db.query(`UPDATE "ProjectBackupState" SET "acceptedIntentId" = $3, "acceptedMd5" = $4 WHERE "projectId" = $1 AND "acceptedGeneration" = $2`,
      [st.projectId, gen, intent.id, intent.artifactMd5]);
    await insertFileRecord(db, ctx, { kind: 'PROJECT_DATA', projectId: st.projectId, backupDate: null, file: f, intent, dataSha256: a.dataSha256, generation: gen });
    await db.query(`UPDATE "BackupRunItem" SET "status" = 'VERIFIED', "finishedAt" = $2, "updatedAt" = $2 WHERE "id" = $1`, [item.id, ts()]);
  });
  await withDb((db) => recordAnomaly(db, { kind: 'STALE_WRITE_REPAIRED', severity: 'INFO', status: 'RESOLVED', projectId: st.projectId, runId: ctx.runId,
    message: `${PROJECT_FILE_NAME} for ${st.projectCode} held an older write; the accepted generation ${gen} was restored.` }));
}

/** Returns false when it ran out of time (resumed on the next slice). */
async function reconcileProjects(ctx: Ctx, cursor: string): Promise<{ done: boolean; cursor: string }> {
  const list = (await withDb((db) => db.query<Row>(
    `SELECT * FROM "ProjectBackupState" WHERE "lifecycle" = 'ACTIVE' AND "acceptedGeneration" > 0 AND "driveFileId" IS NOT NULL AND "projectId" > $1 ORDER BY "projectId"`,
    [cursor]
  ))).rows;
  for (const st of list) {
    if (Date.now() > ctx.deadline) return { done: false, cursor };
    await renewLease(ctx);
    try {
      const f = await DriveClient.getFile(st.driveFileId);
      const p = f?.appProperties || {};
      if (!f || f.trashed) {
        await withDb((db) => recordAnomaly(db, { kind: f ? 'FILE_TRASHED' : 'FILE_MISSING', severity: 'ERROR', projectId: st.projectId, driveFileId: st.driveFileId, runId: ctx.runId,
          message: `${PROJECT_FILE_NAME} for ${st.projectCode} is ${f ? 'in the Drive trash' : 'missing from Drive'}.` }));
      } else if (p.jbIntentId === st.acceptedIntentId && f.md5Checksum === st.acceptedMd5) {
        // matches the accepted version
      } else if (p.jbApp === APP_TAG && f.md5Checksum === p.jbMd5 && Number(p.jbGeneration || 0) <= toNum(st.acceptedGeneration)) {
        await repairProject(ctx, st);
      } else if (p.jbApp === APP_TAG && f.md5Checksum === p.jbMd5) {
        await withDb((db) => recordAnomaly(db, { kind: 'UNACCEPTED_NEWER_WRITE', severity: 'WARNING', projectId: st.projectId, driveFileId: st.driveFileId, runId: ctx.runId,
          message: `${PROJECT_FILE_NAME} for ${st.projectCode} holds generation ${p.jbGeneration}, newer than the accepted ${st.acceptedGeneration}; it will be reconciled by the next run.` }));
      } else {
        await withDb((db) => recordAnomaly(db, { kind: 'MANUALLY_MODIFIED', severity: 'ERROR', projectId: st.projectId, driveFileId: st.driveFileId, runId: ctx.runId,
          message: `${PROJECT_FILE_NAME} for ${st.projectCode} was changed outside the ERP.`, details: { md5: f.md5Checksum } }));
      }
    } catch (err) {
      if (err instanceof FenceLostError) throw err;
      await withDb((db) => recordAnomaly(db, { kind: 'RECONCILE_FAILED', severity: 'WARNING', projectId: st.projectId, runId: ctx.runId, message: errText(err) }));
    }
    cursor = String(st.projectId);
    await withDb((db) => db.query(`UPDATE "BackupRun" SET "phase" = $2 WHERE "id" = $1 AND "leaseToken" = $3::bigint`, [ctx.runId, `FINALIZING:${cursor}`, ctx.token]));
  }
  return { done: true, cursor };
}

export async function purgeRetention(): Promise<number> {
  const cutoff = ts(new Date(Date.now() - backupConfig.stagingRetentionDays * 86_400_000));
  return withDb(async (db) => {
    const r = await db.query(
      `DELETE FROM "BackupSnapshotChunk" c WHERE c."createdAt" < $1
         AND NOT (c."artifactKind" = 'PROJECT_DATA' AND EXISTS (SELECT 1 FROM "ProjectBackupState" s WHERE s."projectId" = c."projectId" AND s."acceptedSnapshotId" = c."snapshotId"))
         AND NOT (c."artifactKind" = 'DAILY' AND EXISTS (SELECT 1 FROM "DailyBackup" d WHERE d."snapshotId" = c."snapshotId" AND d."status" NOT IN ('VERIFIED', 'ABANDONED')))
         AND NOT (c."artifactKind" = 'DELETED_PROJECT' AND EXISTS (SELECT 1 FROM "ProjectBackupState" s WHERE s."projectId" = c."projectId" AND s."deletedRecordVerifiedAt" IS NULL))
         AND NOT EXISTS (SELECT 1 FROM "BackupRunItem" i WHERE i."snapshotId" = c."snapshotId" AND i."itemKind" = c."artifactKind" AND i."artifactKey" = c."artifactKey"
                           AND i."status" NOT IN ('VERIFIED', 'UNCHANGED', 'SUPERSEDED', 'ABANDONED'))`,
      [cutoff]
    );
    await db.query(`UPDATE "BackupSnapshot" s SET "status" = 'PURGED' WHERE s."status" = 'STAGED' AND s."createdAt" < $1
                     AND NOT EXISTS (SELECT 1 FROM "BackupSnapshotChunk" c WHERE c."snapshotId" = s."id")`, [cutoff]);
    return r.rowCount;
  });
}

async function finalize(ctx: Ctx): Promise<boolean> {
  const run = (await withDb((db) => db.query<Row>(`SELECT * FROM "BackupRun" WHERE "id" = $1`, [ctx.runId]))).rows[0];
  const cursor = String(run.phase || '').startsWith('FINALIZING:') ? String(run.phase).slice('FINALIZING:'.length) : '';
  await withDb((db) => db.query(`UPDATE "BackupRun" SET "status" = 'FINALIZING', "phase" = $2 WHERE "id" = $1 AND "leaseToken" = $3::bigint`, [ctx.runId, `FINALIZING:${cursor}`, ctx.token]));
  const rec = await reconcileProjects(ctx, cursor);
  if (!rec.done) return false;

  const state = await withDb((db) => loadState(db));
  try {
    const w = await readWitness();
    await updateWitness(ctx.folders.projects, state, ctx.identityHash, toNum(run.generation || 0), w);
  } catch (err) {
    await withDb((db) => recordAnomaly(db, { kind: 'WITNESS_UPDATE_FAILED', severity: 'WARNING', runId: ctx.runId, message: errText(err) }));
  }

  await fencedTx(ctx, async (db) => {
    const counts = (await db.query<Row>(`SELECT "status", count(*)::int AS n FROM "BackupRunItem" WHERE "runId" = $1 GROUP BY "status"`, [ctx.runId])).rows;
    let ok = 0, bad = 0;
    for (const c of counts) (ITEM_OK.includes(c.status) ? (ok += c.n) : (bad += c.n));
    const openErrors = (await db.query<Row>(`SELECT count(*)::int AS n FROM "BackupAnomaly" WHERE "runId" = $1 AND "status" = 'OPEN' AND "severity" IN ('ERROR', 'CRITICAL')`, [ctx.runId])).rows[0].n;
    const status = bad === 0 && openErrors === 0 ? 'COMPLETED' : 'COMPLETED_WITH_ERRORS';
    await db.query(
      `UPDATE "BackupRun" SET "status" = $2, "phase" = 'DONE', "itemsDone" = $3, "itemsFailed" = $4, "finishedAt" = $5, "updatedAt" = $5,
              "leaseExpiresAt" = NULL, "leaseOwner" = NULL,
              "errorCode" = CASE WHEN $2 = 'COMPLETED' THEN NULL ELSE COALESCE("errorCode", 'ITEMS_INCOMPLETE') END,
              "errorMessage" = CASE WHEN $2 = 'COMPLETED' THEN NULL ELSE COALESCE("errorMessage", $6) END
        WHERE "id" = $1`,
      [ctx.runId, status, ok, bad, ts(), `${bad} item(s) not verified; ${openErrors} open error anomaly(ies).`]
    );
    await db.query(`UPDATE "BackupState" SET "activeRunId" = NULL WHERE "id" = 'PRIMARY' AND "activeRunId" = $1`, [ctx.runId]);
  });

  try {
    await purgeRetention();
  } catch (err) {
    console.warn('[Backup] retention purge failed:', errText(err));
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Driver
// ---------------------------------------------------------------------------------------------------------------
export interface SliceResult {
  runId: string;
  status: string;
  busy: boolean;
  waiting: boolean;
  terminal: boolean;
  errorCode?: string | null;
  message?: string | null;
}

async function runStatus(runId: string): Promise<Row | null> {
  return (await withDb((db) => db.query<Row>(`SELECT * FROM "BackupRun" WHERE "id" = $1`, [runId]))).rows[0] || null;
}

/** Processes one bounded slice of a run under a fenced lease. Safe to call concurrently (losers get busy=true). */
export async function driveRun(runId: string, opts: { owner?: string; budgetMs?: number } = {}): Promise<SliceResult> {
  const owner = opts.owner || `${os.hostname()}:${process.pid}:${crypto.randomBytes(4).toString('hex')}`;
  const run = await runStatus(runId);
  if (!run) throw new BackupError('RUN_NOT_FOUND', 'Backup run not found.', 404);
  if (TERMINAL_RUN.includes(run.status)) return { runId, status: run.status, busy: false, waiting: false, terminal: true, errorCode: run.errorCode, message: run.errorMessage };

  const token = await acquireLease(runId, owner);
  if (!token) return { runId, status: run.status, busy: true, waiting: false, terminal: false };

  let waiting = false;
  const ctxBase = { runId, token, owner, deadline: Date.now() + (opts.budgetMs ?? backupConfig.sliceMs), cache: { verified: new Map() } };
  try {
    const pf = await preflight({ requireEnabled: true, checkDrive: true });
    if (!pf.ok) {
      await withDb((db) => db.query(`UPDATE "BackupRun" SET "errorCode" = $2, "errorMessage" = $3, "updatedAt" = $4 WHERE "id" = $1 AND "leaseToken" = $5::bigint`,
        [runId, pf.code, `Paused: ${pf.message}`, ts(), token]));
      return { runId, status: run.status, busy: false, waiting: true, terminal: false, errorCode: pf.code, message: pf.message };
    }
    const folders = await ensureTopFolders({ verified: new Map() }, pf.rootFolderId!, pf.identity!.hash!, pf.state!.incarnationId);
    const ctx: Ctx = { ...ctxBase, rootFolderId: pf.rootFolderId!, identityHash: pf.identity!.hash!, state: pf.state!, folders };
    await withDb((db) => db.query(`UPDATE "BackupRun" SET "errorCode" = NULL, "errorMessage" = NULL WHERE "id" = $1 AND "leaseToken" = $2::bigint AND "status" = 'RUNNING' AND "errorMessage" LIKE 'Paused:%'`, [runId, token]));

    let first = true; // every slice makes at least one step of progress
    while (first || Date.now() < ctx.deadline) {
      first = false;
      await renewLease(ctx);
      const current = await runStatus(runId);
      if (current?.status === 'FINALIZING') {
        if (await finalize(ctx)) break;
        continue;
      }
      const { item, waiting: w } = await nextItem(runId);
      if (item) {
        await processItem(ctx, item);
        continue;
      }
      if (w) {
        waiting = true;
        break;
      }
      if (await finalize(ctx)) break;
    }
  } catch (err) {
    if (!(err instanceof FenceLostError)) {
      const code = err instanceof BackupError ? err.code : 'SLICE_ERROR';
      await withDb((db) => db.query(`UPDATE "BackupRun" SET "errorCode" = $2, "errorMessage" = $3, "updatedAt" = $4 WHERE "id" = $1 AND "leaseToken" = $5::bigint`,
        [runId, code, `Paused: ${errText(err)}`, ts(), token]));
    }
  } finally {
    await withDb((db) => db.query(`UPDATE "BackupRun" SET "leaseExpiresAt" = NULL, "leaseOwner" = NULL WHERE "id" = $1 AND "leaseToken" = $2::bigint`, [runId, token]));
  }
  const after = (await runStatus(runId))!;
  return { runId, status: after.status, busy: false, waiting, terminal: TERMINAL_RUN.includes(after.status), errorCode: after.errorCode, message: after.errorMessage };
}

const driving = new Set<string>();

/** Drives a run to completion in the background of this process (Render). The lease makes duplicates harmless. */
export function kickRun(runId: string): void {
  if (process.env.NODE_ENV === 'test' && process.env.BACKUP_KICK_IN_TESTS !== '1') return;
  if (driving.has(runId)) return;
  driving.add(runId);
  (async () => {
    try {
      for (let i = 0; i < 2000; i++) {
        const r = await driveRun(runId, { owner: `bg:${os.hostname()}:${process.pid}` });
        if (r.terminal) break;
        if (r.busy || r.waiting) await new Promise((res) => setTimeout(res, r.busy ? 30_000 : 10_000));
        if (r.waiting && r.errorCode) break; // paused on a preflight problem; automation or an Admin resumes
      }
    } catch (err) {
      console.error('[Backup] background driver stopped:', errText(err));
    } finally {
      driving.delete(runId);
    }
  })();
}

// ---------------------------------------------------------------------------------------------------------------
// Entry points used by controllers
// ---------------------------------------------------------------------------------------------------------------
export async function nightly(now = new Date()): Promise<{ runId: string; status: string; action: string; errorCode?: string; message?: string }> {
  const date = istDate(now);
  const active = await withDb(async (db) => {
    const s = await loadState(db);
    if (!s.activeRunId) return null;
    return (await db.query<Row>(`SELECT * FROM "BackupRun" WHERE "id" = $1`, [s.activeRunId])).rows[0] || null;
  });
  if (active && ACTIVE_RUN.includes(active.status)) {
    kickRun(active.id);
    return { runId: active.id, status: active.status, action: 'RESUMED_ACTIVE' };
  }
  const today = (await withDb((db) => db.query<Row>(
    `SELECT * FROM "BackupRun" WHERE "backupDate" = $1::date AND "snapshotId" IS NOT NULL ORDER BY "createdAt" DESC LIMIT 1`, [date]
  ))).rows[0];
  if (today?.status === 'COMPLETED') return { runId: today.id, status: today.status, action: 'ALREADY_COMPLETED' };
  if (today?.status === 'COMPLETED_WITH_ERRORS') {
    const r = await retryRun(today.id, null);
    return { runId: r.runId, status: r.status, action: 'RETRIED' };
  }
  const r = await startRun({ runType: 'SCHEDULED', triggeredBy: 'AUTOMATION', backupDate: date });
  if (r.status !== 'FAILED') kickRun(r.runId);
  return { runId: r.runId, status: r.status, action: r.created ? 'STARTED' : 'RESUMED_ACTIVE', errorCode: r.errorCode, message: r.message };
}

export async function runNow(actor: Actor) {
  const r = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', userId: actor.userId, backupDate: manualBackupDate() });
  await audit(actor, 'BACKUP_RUN_NOW', `Manual backup run ${r.runId}: ${r.status}${r.errorCode ? ` (${r.errorCode})` : ''}.`, r.runId);
  if (r.status !== 'FAILED') kickRun(r.runId);
  return r;
}

/** Retry a finished run: failed/blocked items get fresh attempts using the SAME snapshot (daily keeps its date). */
export async function retryRun(runId: string, actor: Actor | null): Promise<{ runId: string; status: string }> {
  const run = await runStatus(runId);
  if (!run) throw new BackupError('RUN_NOT_FOUND', 'Backup run not found.', 404);
  if (!run.snapshotId) {
    if (!actor) throw new BackupError('NOTHING_TO_RETRY', 'This run never captured a snapshot.');
    const r = await runNow(actor);
    return { runId: r.runId, status: r.status };
  }
  if (!['COMPLETED_WITH_ERRORS', 'FAILED'].includes(run.status)) throw new BackupError('RUN_NOT_RETRYABLE', `Run is ${run.status}.`);
  await withTx(async (db) => {
    const state = await loadState(db, true);
    if (state.activeRunId && state.activeRunId !== runId) {
      const a = (await db.query<Row>(`SELECT "status" FROM "BackupRun" WHERE "id" = $1`, [state.activeRunId])).rows[0];
      if (a && ACTIVE_RUN.includes(a.status)) throw new BackupError('RUN_ACTIVE', 'Another run is active.');
    }
    await db.query(`UPDATE "BackupRunItem" SET "status" = 'PENDING', "attempts" = 0, "updatedAt" = $2 WHERE "runId" = $1 AND "status" IN ('FAILED', 'BLOCKED', 'AMBIGUOUS', 'PENDING', 'IN_PROGRESS')`, [runId, ts()]);
    await db.query(`UPDATE "DailyBackup" SET "status" = 'CAPTURED' WHERE "runId" = $1 AND "status" = 'FAILED'`, [runId]);
    await db.query(`UPDATE "BackupRun" SET "status" = 'RUNNING', "phase" = 'UPLOADING', "finishedAt" = NULL, "errorCode" = NULL, "errorMessage" = NULL, "updatedAt" = $2 WHERE "id" = $1`, [runId, ts()]);
    await db.query(`UPDATE "BackupState" SET "activeRunId" = $1 WHERE "id" = 'PRIMARY'`, [runId]);
  });
  if (actor) await audit(actor, 'BACKUP_RUN_RETRY', `Retried backup run ${runId}.`, runId);
  kickRun(runId);
  return { runId, status: 'RUNNING' };
}

export async function resumeRun(runId: string, actor: Actor): Promise<SliceResult> {
  const run = await runStatus(runId);
  if (!run) throw new BackupError('RUN_NOT_FOUND', 'Backup run not found.', 404);
  if (!['RUNNING', 'FINALIZING'].includes(run.status)) throw new BackupError('RUN_NOT_RESUMABLE', `Run is ${run.status}.`);
  await audit(actor, 'BACKUP_RUN_RESUME', `Resumed backup run ${runId}.`, runId);
  kickRun(runId);
  return { runId, status: run.status, busy: false, waiting: false, terminal: false };
}

export async function abandonRun(runId: string, actor: Actor, reason: string): Promise<void> {
  if (!reason || reason.trim().length < 5) throw new BackupError('REASON_REQUIRED', 'A reason is required.', 400);
  await withTx(async (db) => {
    const run = (await db.query<Row>(`SELECT * FROM "BackupRun" WHERE "id" = $1 FOR UPDATE`, [runId])).rows[0];
    if (!run) throw new BackupError('RUN_NOT_FOUND', 'Backup run not found.', 404);
    if (['COMPLETED', 'ABANDONED'].includes(run.status)) throw new BackupError('RUN_NOT_ABANDONABLE', `Run is ${run.status}.`);
    // Bumping the token fences out any worker still holding the lease.
    await db.query(`UPDATE "BackupRun" SET "status" = 'ABANDONED', "leaseToken" = "leaseToken" + 1, "leaseExpiresAt" = NULL, "leaseOwner" = NULL,
                            "errorCode" = 'ABANDONED', "errorMessage" = $2, "finishedAt" = $3, "updatedAt" = $3 WHERE "id" = $1`, [runId, reason.slice(0, 500), ts()]);
    await db.query(`UPDATE "BackupRunItem" SET "status" = 'ABANDONED', "updatedAt" = $2 WHERE "runId" = $1 AND "status" NOT IN ('VERIFIED', 'UNCHANGED', 'SUPERSEDED')`, [runId, ts()]);
    await db.query(`UPDATE "DailyBackup" SET "status" = 'ABANDONED', "lastError" = $2 WHERE "runId" = $1 AND "status" NOT IN ('VERIFIED', 'ABANDONED')`, [runId, `Abandoned: ${reason.slice(0, 300)}`]);
    await db.query(`UPDATE "BackupState" SET "activeRunId" = NULL WHERE "id" = 'PRIMARY' AND "activeRunId" = $1`, [runId]);
  });
  await audit(actor, 'BACKUP_RUN_ABANDON', `Abandoned backup run ${runId}: ${reason.slice(0, 300)}`, runId);
}

const DECISIONS: Record<string, string[]> = {
  MANUALLY_MODIFIED: ['ALLOW_OVERWRITE', 'ACKNOWLEDGE'],
  UNKNOWN_FILE: ['ACKNOWLEDGE'],
  FILE_MISSING: ['RECREATE', 'ACKNOWLEDGE'],
  FILE_TRASHED: ['RECREATE', 'ACKNOWLEDGE'],
  FILE_MOVED: ['RECREATE', 'ACKNOWLEDGE'],
  FOLDER_MISSING: ['RECREATE', 'ACKNOWLEDGE'],
};

export async function resolveAnomaly(id: string, decision: string, note: string, actor: Actor): Promise<void> {
  const a = (await withDb((db) => db.query<Row>(`SELECT * FROM "BackupAnomaly" WHERE "id" = $1`, [id]))).rows[0];
  if (!a) throw new BackupError('ANOMALY_NOT_FOUND', 'Anomaly not found.', 404);
  if (a.status !== 'OPEN') throw new BackupError('ANOMALY_CLOSED', 'Anomaly is already resolved.');
  if (a.kind === 'REGRESSION_DETECTED' || a.kind === 'INCARNATION_MISMATCH') {
    throw new BackupError('ROTATION_REQUIRED', 'Resolve this with a controlled incarnation rotation.');
  }
  const allowed = DECISIONS[a.kind] || ['ACKNOWLEDGE'];
  if (!allowed.includes(decision)) throw new BackupError('INVALID_DECISION', `Allowed decisions: ${allowed.join(', ')}.`, 400);

  await withTx(async (db) => {
    if (decision === 'ALLOW_OVERWRITE' && a.projectId) {
      await db.query(`UPDATE "ProjectBackupState" SET "overwriteApprovedMd5" = $2 WHERE "projectId" = $1`, [a.projectId, a.details?.md5 ?? null]);
    }
    if (decision === 'RECREATE' && a.kind === 'FOLDER_MISSING') {
      await db.query(`UPDATE "BackupDriveFolder" SET "status" = 'RECREATE' WHERE "driveFolderId" = $1`, [a.driveFileId]);
    } else if (decision === 'RECREATE' && a.projectId) {
      await db.query(`UPDATE "ProjectBackupState" SET "driveFileId" = NULL, "acceptedIntentId" = NULL WHERE "projectId" = $1 AND "lifecycle" = 'ACTIVE'`, [a.projectId]);
    }
    if (a.projectId && decision !== 'ACKNOWLEDGE') {
      await db.query(`UPDATE "BackupRunItem" SET "status" = 'PENDING', "attempts" = 0, "updatedAt" = $2 WHERE "projectId" = $1 AND "status" = 'BLOCKED'`, [a.projectId, ts()]);
    }
    await db.query(`UPDATE "BackupAnomaly" SET "status" = 'RESOLVED', "decision" = $2, "decisionNote" = $3, "resolvedByUserId" = $4, "resolvedAt" = $5 WHERE "id" = $1`,
      [id, decision, (note || '').slice(0, 1000), actor.userId, ts()]);
  });
  await audit(actor, 'BACKUP_ANOMALY_RESOLVED', `Backup anomaly ${a.kind} resolved with ${decision}.`, id);
}

/** Lists Drive files inside backup folders that the ledger does not know about (never modifies them). */
export async function scanUnknownFiles(actor: Actor): Promise<Row[]> {
  await driveRoot();
  const known = await withDb(async (db) => {
    const ids = new Set<string>();
    for (const q of [`SELECT "driveFileId" AS id FROM "BackupFileRecord"`, `SELECT "driveFolderId" AS id FROM "BackupDriveFolder"`,
      `SELECT "driveFileId" AS id FROM "ProjectBackupState" WHERE "driveFileId" IS NOT NULL`,
      `SELECT "deletedRecordFileId" AS id FROM "ProjectBackupState" WHERE "deletedRecordFileId" IS NOT NULL`,
      `SELECT "driveFileId" AS id FROM "DailyBackup" WHERE "driveFileId" IS NOT NULL`]) {
      for (const r of (await db.query<Row>(q)).rows) ids.add(String(r.id));
    }
    return { ids, folders: (await db.query<Row>(`SELECT * FROM "BackupDriveFolder" WHERE "status" = 'CREATED'`)).rows };
  });
  const unknown: Row[] = [];
  for (const folder of known.folders) {
    for (const f of await DriveClient.listChildren(String(folder.driveFolderId))) {
      if (!known.ids.has(f.id)) {
        unknown.push({ id: f.id, name: f.name, folder: folder.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime });
        await withDb((db) => recordAnomaly(db, { kind: 'UNKNOWN_FILE', severity: 'WARNING', driveFileId: f.id,
          message: `Unrecognised item "${f.name}" in backup folder "${folder.name}". It was not modified.` }));
      }
    }
  }
  await audit(actor, 'BACKUP_SCAN_UNKNOWN', `Scanned backup folders: ${unknown.length} unrecognised item(s).`);
  return unknown;
}

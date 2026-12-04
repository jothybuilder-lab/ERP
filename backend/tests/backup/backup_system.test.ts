import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { pgPool, prisma } from '../../src/lib/prisma';
import { generateToken } from '../../src/utils/crypto';
import { captureSnapshot } from '../../src/backup/snapshot';
import {
  abandonRun, driveRun, preflight, purgeRetention, resolveAnomaly, retryRun, rotateIncarnation, ROTATION_PHRASE, startRun,
} from '../../src/backup/engine';
import { getDashboard } from '../../src/backup/health';
import { checkIdentity, probeIdentity } from '../../src/backup/identity';
import { scanForSecrets } from '../../src/backup/sanitize';
import { withDb } from '../../src/backup/db';
import { FakeDrive } from './fakeDrive';
import { actorOf, applyEnv, createProject, enable, ENV, fullRun, installDrive, q, resetDatabase, runToEnd, seedBase } from './helpers';

const D1 = '2026-11-28';
const D2 = '2026-11-29';
const D3 = '2026-11-30';

let drive: FakeDrive;
let admin: any;
let engineer: any;

beforeAll(() => applyEnv());
afterAll(() => vi.restoreAllMocks());

beforeEach(async () => {
  applyEnv();
  delete process.env.BACKUP_EXPECTED_DB_IDENTITY;
  await resetDatabase();
  drive = new FakeDrive();
  installDrive(drive);
  ({ admin, engineer } = await seedBase());
});

const projectFile = (code: string, name = `Project ${code}`) => `Projects/${code} - ${name}/project-data.json`;

// ---------------------------------------------------------------------------------------------------------------
describe('Stage 1 — database foundation (tombstones and guards)', () => {
  it('writes tombstones for a cascading project delete, atomically and with project attribution', async () => {
    const p = await createProject(admin.id, 'JB-T1');
    await prisma.project.delete({ where: { id: p.id } });
    const rows = await q(`SELECT "tableName", "projectId", "viaCascade", "parentTable", "eventId" FROM "BackupTombstone" ORDER BY "ordinal"`);
    const tables = rows.map((r) => r.tableName);
    for (const t of ['Project', 'Client', 'Quotation', 'QuotationItem', 'Budget', 'Expense']) expect(tables).toContain(t);
    expect(rows.every((r) => r.projectId === p.id)).toBe(true);
    expect(rows.find((r) => r.tableName === 'Project').viaCascade).toBe(false);
    expect(rows.find((r) => r.tableName === 'QuotationItem')).toMatchObject({ viaCascade: true, parentTable: 'Quotation' });
    expect(new Set(rows.map((r) => r.eventId)).size).toBe(rows.length);
  });

  it('records SET NULL caused by a referenced row deletion but not ordinary edits', async () => {
    // Extra Work Package FKs are ON DELETE NO ACTION (a package with records cannot be deleted, so its
    // records can never silently fall back to the main project). The SET NULL path is exercised through
    // the reviewer reference instead.
    const p = await createProject(admin.id, 'JB-T2');
    const reviewer = await prisma.user.create({ data: { fullName: 'Reviewer', email: 'reviewer-t2@jb.test', passwordHash: '$argon2id$x', role: 'ADMIN' } });
    const e = await prisma.expense.create({ data: { projectId: p.id, submittedById: admin.id, reviewedById: reviewer.id, category: 'FUEL', expenseDate: new Date(), amount: 1, paidToVendor: 'v', description: 'd' } });
    await prisma.expense.update({ where: { id: e.id }, data: { reviewedById: null } });
    await prisma.expense.update({ where: { id: e.id }, data: { reviewedById: reviewer.id } });
    expect(await q(`SELECT 1 FROM "BackupTombstone" WHERE "eventKind" = 'REFERENCE_CLEARED'`)).toHaveLength(0);
    await prisma.user.delete({ where: { id: reviewer.id } });
    const cleared = await q(`SELECT "tableName", "rowId", "clearedColumn", "clearedValue" FROM "BackupTombstone" WHERE "eventKind" = 'REFERENCE_CLEARED'`);
    expect(cleared).toEqual([{ tableName: 'Expense', rowId: e.id, clearedColumn: 'reviewedById', clearedValue: reviewer.id }]);
  });

  it('refuses to delete an Extra Work Package that still has records (no silent fallback to the main project)', async () => {
    const p = await createProject(admin.id, 'JB-T2B');
    const wp = await prisma.workPackage.create({ data: { projectId: p.id, packageName: 'EP-1' } });
    const e = await prisma.expense.create({ data: { projectId: p.id, workPackageId: wp.id, submittedById: admin.id, category: 'FUEL', expenseDate: new Date(), amount: 1, paidToVendor: 'v', description: 'd' } });
    await expect(prisma.workPackage.delete({ where: { id: wp.id } })).rejects.toThrow();
    expect((await prisma.expense.findUnique({ where: { id: e.id } }))?.workPackageId).toBe(wp.id);
  });

  it('keeps user tombstones free of credentials and contact details', async () => {
    const u = await prisma.user.create({ data: { fullName: 'Temp', email: 'temp@jb.test', passwordHash: '$argon2id$x', phone: '1' } });
    await prisma.user.delete({ where: { id: u.id } });
    const [t] = await q(`SELECT "rowData" FROM "BackupTombstone" WHERE "tableName" = 'User'`);
    expect(Object.keys(t.rowData).sort()).toEqual(['createdAt', 'fullName', 'id', 'isActive', 'role', 'updatedAt']);
  });

  it('blocks TRUNCATE, ledger mutation and deletes without an incarnation (delete rolls back)', async () => {
    await expect(pgPool.query('TRUNCATE "ExpenseHistory"')).rejects.toThrow(/JB_BACKUP_TRUNCATE_BLOCKED/);
    await expect(pgPool.query('TRUNCATE "Project" CASCADE')).rejects.toThrow(/JB_BACKUP_TRUNCATE_BLOCKED/);
    await createProject(admin.id, 'JB-T3');
    await expect(pgPool.query(`UPDATE "BackupTombstone" SET "rowId" = 'x'`)).resolves.toBeDefined(); // zero rows: nothing to update
    await prisma.expense.deleteMany({});
    await expect(pgPool.query(`UPDATE "BackupTombstone" SET "rowId" = 'x'`)).rejects.toThrow(/APPEND_ONLY/);
    await expect(pgPool.query(`DELETE FROM "BackupTombstone"`)).rejects.toThrow(/APPEND_ONLY/);
    await expect(pgPool.query(`DELETE FROM "BackupState"`)).rejects.toThrow(/DELETE_BLOCKED/);
    await expect(pgPool.query(`UPDATE "BackupState" SET "incarnationId" = ''`)).rejects.toThrow(/INCARNATION_MISSING/);

    const c = await pgPool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL session_replication_role = replica');
      await c.query(`UPDATE "BackupState" SET "incarnationId" = ''`);
      await c.query('SET LOCAL session_replication_role = origin');
      await expect(c.query(`DELETE FROM "Project"`)).rejects.toThrow(/JB_BACKUP_INCARNATION_MISSING/);
      await c.query('ROLLBACK');
    } finally {
      c.release();
    }
    expect(await prisma.project.count()).toBe(1);
  });

  it('forbids accepted-generation regression and changing a daily backup snapshot binding', async () => {
    await q(`INSERT INTO "ProjectBackupState" ("projectId","projectCode","projectName","acceptedGeneration") VALUES ('px','C','N',5)`);
    await expect(q(`UPDATE "ProjectBackupState" SET "acceptedGeneration" = 4 WHERE "projectId" = 'px'`)).rejects.toThrow(/STALE_ACCEPT/);
    await q(`INSERT INTO "DailyBackup" ("backupDate","snapshotId","generation") VALUES ('2026-01-01','s1',1)`);
    await expect(q(`UPDATE "DailyBackup" SET "snapshotId" = 's2' WHERE "backupDate" = '2026-01-01'`)).rejects.toThrow(/DAILY_SNAPSHOT_FIXED/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Stage 2 — snapshot, generations and privacy', () => {
  it('fixes generation order to snapshot order: an older snapshot cannot take a later generation (40001)', async () => {
    const c = await pgPool.connect();
    try {
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      await c.query('SELECT count(*) FROM "Project"'); // snapshot taken now
      await q(`INSERT INTO "BackupRun" ("id","runType","triggeredBy","status") VALUES ('00000000-0000-4000-8000-000000000001','MANUAL','ADMIN','CAPTURING')`);
      await captureSnapshot({ runId: '00000000-0000-4000-8000-000000000001', backupDate: null });
      await expect(c.query(`UPDATE "BackupState" SET "lastGeneration" = "lastGeneration" + 1 WHERE "id" = 'PRIMARY'`)).rejects.toMatchObject({ code: '40001' });
      await c.query('ROLLBACK');
    } finally {
      c.release();
    }
  });

  it('concurrent captures retry and get distinct increasing generations', async () => {
    await createProject(admin.id, 'JB-C1');
    const ids = ['00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a3'];
    for (const id of ids) await q(`INSERT INTO "BackupRun" ("id","runType","triggeredBy","status") VALUES ($1,'MANUAL','ADMIN','CAPTURING')`, [id]);
    const res = await Promise.all(ids.map((id) => captureSnapshot({ runId: id, backupDate: null })));
    expect(new Set(res.map((r) => r.generation)).size).toBe(3);
    const snaps = await q(`SELECT "generation"::int AS g, "captureXmax"::text AS x FROM "BackupSnapshot" ORDER BY "generation"`);
    for (let i = 1; i < snaps.length; i++) expect(BigInt(snaps[i].x) >= BigInt(snaps[i - 1].x)).toBe(true);
  });

  it('exports only allowed user fields, keeps client contacts, removes account e-mails from audit text and never leaks secrets', async () => {
    await enable(admin);
    const p = await createProject(admin.id, 'JB-P1');
    await prisma.auditLog.create({ data: { action: 'ENGINEER_UPDATE', entityType: 'USER', entityId: engineer.id, userId: admin.id, userEmail: 'owner@jb.test', ipAddress: '10.0.0.1', userAgent: 'UA',
      newValues: JSON.stringify({ email: 'eng@jb.test', phone: '9000000002', fullName: 'Site Eng' }), details: 'Updated eng@jb.test' } });
    await prisma.auditLog.create({ data: { action: 'PROJECT_CREATE', entityType: 'PROJECT', entityId: p.id, userId: admin.id, details: 'Created' } });
    const { end } = await fullRun(D1);
    expect(end.status).toBe('COMPLETED');

    const daily = drive.json(`Daily Complete Backups/2026/11/${D1}.json`);
    const text = JSON.stringify(daily.data);
    expect(scanForSecrets(text)).toEqual([]);
    for (const leaked of ['passwordHash', 'owner@jb.test', 'eng@jb.test', '9000000001', 'encryptedRefreshToken', '10.0.0.1', 'username', 'sessions']) expect(text).not.toContain(leaked);
    expect(Object.keys(daily.data.users[0]).sort()).toEqual(['createdAt', 'fullName', 'id', 'isActive', 'role', 'updatedAt']);
    expect(daily.data.clients[0]).toMatchObject({ email: 'client-jb-p1@clientco.in', phone: '9876543210', gstinOrPan: '33ABCDE1234F1Z5' });
    const userAudit = daily.data.auditLogs.find((a: any) => a.entityType === 'USER');
    expect(userAudit.newValues).toEqual({ fullName: 'Site Eng' });
    expect(userAudit.details).toBe('Updated [removed]');
  });

  it('fails closed when a credential pattern appears in business data', async () => {
    await enable(admin);
    const p = await createProject(admin.id, 'JB-S1');
    await prisma.expense.create({ data: { projectId: p.id, submittedById: admin.id, category: 'OTHER', expenseDate: new Date(), amount: 1, paidToVendor: 'x',
      description: 'pasted token ya29.a0AfH6SMBexampleexampleexample' } });
    const r = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', userId: admin.id, backupDate: D1 });
    expect(r).toMatchObject({ status: 'FAILED', errorCode: 'SECRET_DETECTED' });
    expect(drive.byName('project-data.json')).toHaveLength(0);
    expect(await q(`SELECT 1 FROM "BackupSnapshot"`)).toHaveLength(0); // capture rolled back entirely
    expect((await q(`SELECT "activeRunId" FROM "BackupState"`))[0].activeRunId).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Stage 3 — Google Drive (sandbox) behaviour', () => {
  it('creates the folder structure, project files and an immutable daily file, all verified', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-1', 'Villa');
    await createProject(admin.id, 'JB-2', 'Office');
    const { end } = await fullRun(D1);
    expect(end.status).toBe('COMPLETED');

    const f1 = drive.json(projectFile('JB-1', 'Villa'));
    expect(f1.manifest).toMatchObject({ artifactKind: 'PROJECT_DATA', projectCode: 'JB-1', generation: 1 });
    expect(f1.data.quotations[0].grandTotal).toBe(120000);
    expect(f1.data.budget[0].targetProfitMargin).toBe(15);
    expect(drive.json(projectFile('JB-2', 'Office')).data.project[0].projectCode).toBe('JB-2');
    const dailyFile = drive.path(`Daily Complete Backups/2026/11/${D1}.json`)!;
    expect(dailyFile.contentRestrictions).toBeTruthy();
    expect((await q(`SELECT "status" FROM "DailyBackup"`))[0].status).toBe('VERIFIED');
    expect(await q(`SELECT 1 FROM "BackupFileRecord"`)).toHaveLength(3);
  });

  it('does not rewrite unchanged projects; writes only the changed one in place; never a second daily per date', async () => {
    await enable(admin);
    const p1 = await createProject(admin.id, 'JB-1', 'Villa');
    await createProject(admin.id, 'JB-2', 'Office');
    await fullRun(D1);
    const rev1 = drive.path(projectFile('JB-2', 'Office'))!.revisions;

    await prisma.expense.create({ data: { projectId: p1.id, submittedById: admin.id, category: 'FOOD', expenseDate: new Date(), amount: 42, paidToVendor: 'Hotel', description: 'Lunch' } });
    const { end } = await fullRun(D1); // same date again
    expect(end.status).toBe('COMPLETED');
    const items = await q(`SELECT "itemKind", "status", "artifactKey" FROM "BackupRunItem" WHERE "runId" = $1 ORDER BY "itemKind"`, [end.runId]);
    expect(items.filter((i) => i.itemKind === 'DAILY')).toHaveLength(0);
    expect(items.find((i) => i.status === 'UNCHANGED')).toBeTruthy();
    expect(drive.path(projectFile('JB-2', 'Office'))!.revisions).toBe(rev1);
    expect(drive.byName('project-data.json')).toHaveLength(2);
    const f1 = drive.json(projectFile('JB-1', 'Villa'));
    expect(f1.manifest.generation).toBe(2);
    expect(f1.data.expenses.some((e: any) => e.amount === 42)).toBe(true);
    expect(drive.byName(`${D1}.json`)).toHaveLength(1);
  });

  it('reconciles an upload that was applied but whose response was lost (no duplicate, verified)', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-1', 'Villa');
    drive.addFault({ match: (m, u) => m === 'POST' && u.pathname === '/upload/drive/v3/files', mode: 'apply-then-fail' });
    const { end } = await fullRun(D1);
    expect(end.status).toBe('COMPLETED');
    expect(drive.byName('project-data.json').length + drive.byName(`${D1}.json`).length).toBe(2);
    expect((await q(`SELECT count(*)::int AS n FROM "BackupUploadIntent" WHERE "state" = 'VERIFIED'`))[0].n).toBe(2);
  });

  it('retries a create that never reached Drive using the same pre-generated id', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-1', 'Villa');
    drive.addFault({ match: (m, u) => m === 'POST' && u.pathname === '/upload/drive/v3/files', mode: 'drop-before' });
    const { end } = await fullRun(D1);
    expect(end.status).toBe('COMPLETED');
    const intents = await q(`SELECT "driveFileId", "state" FROM "BackupUploadIntent" WHERE "artifactKind" = 'DAILY' ORDER BY "createdAt"`);
    expect(new Set(intents.map((i) => i.driveFileId)).size).toBe(1);
    expect(drive.byName(`${D1}.json`)).toHaveLength(1);
  });

  it('repairs a stale in-flight write that lands after a newer generation was accepted', async () => {
    await enable(admin);
    const p = await createProject(admin.id, 'JB-1', 'Villa');
    await fullRun(D1);

    // Run A: hold its project update (request "times out" but is still in flight), then abandon it.
    await prisma.expense.create({ data: { projectId: p.id, submittedById: admin.id, category: 'FOOD', expenseDate: new Date(), amount: 7, paidToVendor: 'A', description: 'A' } });
    drive.addFault({ match: (m, u) => m === 'PATCH' && u.pathname.startsWith('/upload/drive/v3/files/'), mode: 'hold' });
    const a = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', backupDate: null });
    await driveRun(a.runId, { owner: 'worker-A', budgetMs: 1 }); // one item: its request hangs
    await abandonRun(a.runId, actorOf(admin), 'simulated hung worker');

    // Run B: newer generation accepted.
    await prisma.expense.create({ data: { projectId: p.id, submittedById: admin.id, category: 'FOOD', expenseDate: new Date(), amount: 8, paidToVendor: 'B', description: 'B' } });
    const b = await fullRun(D2);
    expect(b.end.status).toBe('COMPLETED');
    const acceptedGen = Number((await q(`SELECT "acceptedGeneration"::int AS g FROM "ProjectBackupState" WHERE "projectId" = $1`, [p.id]))[0].g);

    // The stale request from A finally lands and overwrites the newer content.
    await drive.releaseHeld();
    expect(drive.json(projectFile('JB-1', 'Villa')).manifest.generation).toBeLessThan(acceptedGen);

    // Next run's reconciliation detects and repairs it from the retained accepted copy.
    const c = await fullRun(D3);
    expect(c.end.status).toBe('COMPLETED');
    const f = drive.json(projectFile('JB-1', 'Villa'));
    expect(f.manifest.generation).toBeGreaterThanOrEqual(acceptedGen);
    expect(f.data.expenses.some((e: any) => e.amount === 8)).toBe(true);
    expect(await q(`SELECT 1 FROM "BackupAnomaly" WHERE "kind" = 'STALE_WRITE_REPAIRED'`)).toHaveLength(1);
  });

  it('fences workers: a concurrent slice gets busy, an expired lease is taken over with a higher token', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-1', 'Villa');
    const r = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', backupDate: null });
    await q(`UPDATE "BackupRun" SET "leaseToken" = 10, "leaseOwner" = 'other', "leaseExpiresAt" = (now() AT TIME ZONE 'UTC') + interval '1 hour' WHERE "id" = $1`, [r.runId]);
    expect((await driveRun(r.runId)).busy).toBe(true);
    await q(`UPDATE "BackupRun" SET "leaseExpiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 hour' WHERE "id" = $1`, [r.runId]);
    const end = await runToEnd(r.runId);
    expect(end, JSON.stringify(end)).toMatchObject({ status: 'COMPLETED' });
    expect(Number((await q(`SELECT "leaseToken"::int AS t FROM "BackupRun" WHERE "id" = $1`, [r.runId]))[0].t)).toBeGreaterThan(10);
  });

  it('never overwrites a manually modified project file until an Admin allows it', async () => {
    await enable(admin);
    const p = await createProject(admin.id, 'JB-1', 'Villa');
    await fullRun(D1);
    const f = drive.path(projectFile('JB-1', 'Villa'))!;
    f.content = Buffer.from('{"edited":"by hand"}');
    f.revisions++;
    await prisma.expense.create({ data: { projectId: p.id, submittedById: admin.id, category: 'FOOD', expenseDate: new Date(), amount: 9, paidToVendor: 'x', description: 'x' } });
    const { end } = await fullRun(D2);
    expect(end.status).toBe('COMPLETED_WITH_ERRORS');
    expect(f.content.toString()).toBe('{"edited":"by hand"}');
    const [an] = await q(`SELECT "id", "kind" FROM "BackupAnomaly" WHERE "status" = 'OPEN' AND "kind" = 'MANUALLY_MODIFIED'`);
    expect(an).toBeTruthy();

    await resolveAnomaly(an.id, 'ALLOW_OVERWRITE', 'checked: stray edit', actorOf(admin));
    const retried = await retryRun(end.runId, actorOf(admin));
    const fin = await runToEnd(retried.runId);
    expect(fin.status).toBe('COMPLETED');
    expect(JSON.parse(f.content!.toString()).manifest.artifactKind).toBe('PROJECT_DATA');
  });

  it('completes a late daily backup with its original snapshot and date', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-1', 'Villa');
    process.env.BACKUP_MAX_ITEM_ATTEMPTS = '2';
    for (let i = 0; i < 2; i++) drive.addFault({ match: (m, u) => m === 'POST' && u.pathname === '/upload/drive/v3/files' && true, mode: 'http500' });
    // Only the daily create fails: project folder exists, project create is also a POST — make daily go first (it does).
    const r1 = await fullRun(D1);
    delete process.env.BACKUP_MAX_ITEM_ATTEMPTS;
    expect(r1.end.status).toBe('COMPLETED_WITH_ERRORS');
    const [d1] = await q(`SELECT "status", "generation"::int AS g, "snapshotId" FROM "DailyBackup" WHERE "backupDate" = $1`, [D1]);
    expect(d1.status).toBe('FAILED');

    const r2 = await fullRun(D2);
    expect(r2.end.status).toBe('COMPLETED');
    const late = drive.json(`Daily Complete Backups/2026/11/${D1}.json`);
    expect(late.manifest.generation).toBe(d1.g);
    expect(late.manifest.snapshotId).toBe(d1.snapshotId);
    expect(late.manifest.backupDate).toBe(D1);
    expect(drive.json(`Daily Complete Backups/2026/11/${D2}.json`).manifest.generation).toBeGreaterThan(d1.g);
  });

  it('records a deleted project once, preserves project-data.json, and reconstructs from tombstones', async () => {
    await enable(admin);
    const p = await createProject(admin.id, 'JB-9', 'Demolished');
    await fullRun(D1);
    const before = drive.path(projectFile('JB-9', 'Demolished'))!;
    const beforeContent = before.content!.toString();
    // a record created after the last backup, then deleted with the project
    await prisma.labourRecord.create({ data: { projectId: p.id, recordedById: admin.id, workDate: new Date(), tradeType: 'Mason', totalWage: 900 } });
    await prisma.project.delete({ where: { id: p.id } });

    const { end } = await fullRun(D2);
    expect(end.status).toBe('COMPLETED');
    expect(before.content!.toString()).toBe(beforeContent);
    const rec = drive.json('Projects/JB-9 - Demolished/deleted-project-record.json');
    expect(rec.manifest).toMatchObject({ artifactKind: 'DELETED_PROJECT', projectId: p.id, completeness: { projectTombstone: true, lastBackupAvailable: true, recordsWithoutTombstone: 0 } });
    expect(rec.data.reconstruction.sections.labourRecords[0]).toMatchObject({ source: 'tombstone' });
    expect(rec.data.reconstruction.sections.expenses[0].source).toBe('tombstone');
    expect(rec.data.lastVerifiedBackup.available).toBe(true);

    await fullRun(D3);
    expect(drive.byName('deleted-project-record.json')).toHaveLength(1);
    expect((await q(`SELECT "lifecycle" FROM "ProjectBackupState" WHERE "projectId" = $1`, [p.id]))[0].lifecycle).toBe('DELETED_RECORDED');
  });

  it('is honest about a project deleted without tombstone protection', async () => {
    await enable(admin);
    const p = await createProject(admin.id, 'JB-8', 'Bypassed');
    await fullRun(D1);
    const c = await pgPool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL session_replication_role = replica'); // simulates a delete that bypassed triggers
      for (const t of ['QuotationItem', 'Quotation', 'Budget', 'Expense', 'Client', 'Project']) await c.query(`DELETE FROM "${t}"`);
      await c.query('COMMIT');
    } finally {
      c.release();
    }
    await fullRun(D2);
    const rec = drive.json('Projects/JB-8 - Bypassed/deleted-project-record.json');
    expect(rec.manifest.completeness.projectTombstone).toBe(false);
    expect(rec.data.reconstruction.deletedWithoutTombstone.length).toBeGreaterThan(0);
    expect(rec.data.reconstruction.notes.join(' ')).toMatch(/without tombstone protection/);
    expect(p.id).toBeTruthy();
  });

  it('uses resumable uploads for large files (create and in-place update)', async () => {
    process.env.BACKUP_MULTIPART_LIMIT_BYTES = '100';
    try {
      await enable(admin);
      const p = await createProject(admin.id, 'JB-1', 'Villa');
      expect((await fullRun(D1)).end.status).toBe('COMPLETED');
      await prisma.expense.create({ data: { projectId: p.id, submittedById: admin.id, category: 'FOOD', expenseDate: new Date(), amount: 11, paidToVendor: 'x', description: 'x' } });
      expect((await fullRun(D2)).end.status).toBe('COMPLETED');
      expect(drive.calls.some((c) => c.method === 'PUT')).toBe(true);
      expect(drive.json(projectFile('JB-1', 'Villa')).data.expenses.some((e: any) => e.amount === 11)).toBe(true);
    } finally {
      delete process.env.BACKUP_MULTIPART_LIMIT_BYTES;
    }
  });

  it('refuses to start when Drive quota is below the safety margin', async () => {
    await enable(admin);
    drive.quota.usage = drive.quota.limit - 10 * 1024 * 1024;
    const r = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', backupDate: null });
    expect(r).toMatchObject({ status: 'FAILED', errorCode: 'DRIVE_QUOTA_LOW' });
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Identity, incarnation and regression', () => {
  it('fails closed in production without a Neon-verified identity', async () => {
    process.env.BACKUP_ENVIRONMENT = 'production';
    const id = await withDb((db) => probeIdentity(db, 'x'));
    expect(id.kind).toBe('unverifiable');
    expect(checkIdentity(id, null, false)).toMatchObject({ ok: false, code: 'IDENTITY_UNVERIFIABLE' });
    process.env.BACKUP_ENVIRONMENT = 'sandbox';
    const pf = await preflight({ requireEnabled: true, checkDrive: false });
    expect(pf.code).toBe('IDENTITY_NOT_BOUND');
  });

  it('accepts a Neon identity in production only when it matches BACKUP_EXPECTED_DB_IDENTITY', () => {
    process.env.BACKUP_ENVIRONMENT = 'production';
    const neon = { kind: 'neon' as const, label: 'neon:t1:tl1:neondb', hash: 'h1', database: 'neondb', neonTenantId: 't1', neonTimelineId: 'tl1', reason: null };
    expect(checkIdentity(neon, null, false).code).toBe('IDENTITY_NOT_CONFIGURED');
    process.env.BACKUP_EXPECTED_DB_IDENTITY = 'neon:t1:OTHER:neondb';
    expect(checkIdentity(neon, null, false).code).toBe('IDENTITY_MISMATCH');
    process.env.BACKUP_EXPECTED_DB_IDENTITY = 'neon:t1:tl1:neondb';
    expect(checkIdentity(neon, null, false).ok).toBe(true);
    expect(checkIdentity(neon, 'different-bound-hash', false).code).toBe('IDENTITY_MISMATCH');
    process.env.BACKUP_ENVIRONMENT = 'sandbox';
  });

  it('detects a database restore via the Drive witness and recovers only through controlled rotation', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-1', 'Villa');
    await fullRun(D1);
    // Simulate restore: Drive has seen generation 50 for the same incarnation.
    const folder = drive.path('Projects')!;
    folder.appProperties.jbMaxGen = '50';
    const r = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', backupDate: null });
    expect(r).toMatchObject({ status: 'FAILED', errorCode: 'REGRESSION_DETECTED' });
    expect((await q(`SELECT "regressionDetected" FROM "BackupState"`))[0].regressionDetected).toBe(true);

    await expect(rotateIncarnation(actorOf(admin), 'restored from Neon PITR', 'yes')).rejects.toThrow(/ROTATE INCARNATION/);
    const rot = await rotateIncarnation(actorOf(admin), 'Neon point-in-time restore on 2026-11-29', ROTATION_PHRASE);
    expect(rot.seq).toBe(2);
    expect(rot.generationFloor).toBeGreaterThan(50);
    const { end } = await fullRun(D2);
    expect(end.status).toBe('COMPLETED');
    expect(Number((await q(`SELECT "lastGeneration"::int AS g FROM "BackupState"`))[0].g)).toBeGreaterThan(50);
    expect(Number(drive.path('Projects')!.appProperties.jbMaxGen)).toBeGreaterThan(50);
    expect(drive.path('Projects')!.appProperties.jbIncarnation).toBe((await q(`SELECT "incarnationId" FROM "BackupState"`))[0].incarnationId);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Retention and health reporting', () => {
  it('purges old staged chunks but never the accepted copy', async () => {
    await enable(admin);
    const p = await createProject(admin.id, 'JB-1', 'Villa');
    await fullRun(D1);
    await prisma.expense.create({ data: { projectId: p.id, submittedById: admin.id, category: 'FOOD', expenseDate: new Date(), amount: 3, paidToVendor: 'x', description: 'x' } });
    await fullRun(D2);
    await q(`UPDATE "BackupSnapshotChunk" SET "createdAt" = now() - interval '60 days'`);
    const purged = await purgeRetention();
    expect(purged).toBeGreaterThan(0);
    const [st] = await q(`SELECT "acceptedSnapshotId" FROM "ProjectBackupState" WHERE "projectId" = $1`, [p.id]);
    expect(await q(`SELECT 1 FROM "BackupSnapshotChunk" WHERE "snapshotId" = $1 AND "projectId" = $2`, [st.acceptedSnapshotId, p.id])).not.toHaveLength(0);
    await expect(q(`DELETE FROM "BackupSnapshotChunk" WHERE "snapshotId" = $1 AND "projectId" = $2`, [st.acceptedSnapshotId, p.id])).rejects.toThrow(/CHUNK_PINNED/);
  });

  it('a good daily backup does not hide a failed project backup', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-1', 'Villa');
    await fullRun(D1);
    const pid = (await prisma.project.findFirst())!.id;
    await prisma.expense.create({ data: { projectId: pid, submittedById: admin.id, category: 'FOOD', expenseDate: new Date(), amount: 4, paidToVendor: 'x', description: 'x' } });
    drive.path(projectFile('JB-1', 'Villa'))!.trashed = true;
    const { end } = await fullRun(D2);
    expect(end.status).toBe('COMPLETED_WITH_ERRORS');
    expect((await q(`SELECT "status" FROM "DailyBackup" WHERE "backupDate" = $1`, [D2]))[0].status).toBe('VERIFIED');
    const dash = await getDashboard();
    expect(dash.components.daily).not.toBe('CRITICAL');
    expect(dash.overall).toBe('CRITICAL');
    expect(dash.projects.problems.length + dash.anomalies.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Stage 4/5 — authorization and automation endpoints', () => {
  it('site engineers cannot reach any backup control or information', async () => {
    const tok = generateToken({ userId: engineer.id, email: engineer.email, role: 'SITE_ENGINEER' } as any);
    for (const [m, path] of [['get', '/api/backup/system/dashboard'], ['get', '/api/backup/system/runs'], ['post', '/api/backup/system/runs'],
      ['post', '/api/backup/system/enable'], ['post', '/api/backup/system/incarnation/rotate'], ['get', '/api/backup/system/files']] as const) {
      const res = await (request(app) as any)[m](path).set('Authorization', `Bearer ${tok}`);
      expect(res.status, path).toBe(403);
      expect(JSON.stringify(res.body)).not.toMatch(/grandTotal|targetProfitMargin/);
    }
  });

  it('admins get the dashboard; automation requires the secret token and returns status only', async () => {
    const tok = generateToken({ userId: admin.id, email: admin.email, role: 'ADMIN' } as any);
    const dash = await request(app).get('/api/backup/system/dashboard').set('Authorization', `Bearer ${tok}`);
    expect(dash.status).toBe(200);
    expect(dash.body.data.overall).toBe('DISABLED');

    expect((await request(app).post('/api/backup/automation/nightly')).status).toBe(401);
    expect((await request(app).post('/api/backup/automation/nightly').set('X-Backup-Automation-Token', 'wrong')).status).toBe(401);
    await enable(admin);
    await createProject(admin.id, 'JB-1', 'Villa');
    const ok = await request(app).post('/api/backup/automation/nightly').set('X-Backup-Automation-Token', ENV.BACKUP_AUTOMATION_TOKEN);
    expect(ok.status).toBe(200);
    const runId = ok.body.data.runId;
    let status = ok.body.data.status;
    for (let i = 0; i < 30 && !['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED'].includes(status); i++) {
      const c = await request(app).post(`/api/backup/automation/runs/${runId}/continue`).set('X-Backup-Automation-Token', ENV.BACKUP_AUTOMATION_TOKEN);
      status = c.body.data.status;
    }
    expect(status).toBe('COMPLETED');
    const s = await request(app).get(`/api/backup/automation/runs/${runId}`).set('X-Backup-Automation-Token', ENV.BACKUP_AUTOMATION_TOKEN);
    expect(JSON.stringify(s.body)).not.toMatch(/Villa|grandTotal|Client JB-1/);
  });
});

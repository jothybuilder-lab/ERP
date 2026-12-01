import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { pgPool, prisma } from '../../src/lib/prisma';
import { DriveClient } from '../../src/backup/drive';
import { driveRun, enableBackups, preflight, purgeRetention, retryRun, startRun } from '../../src/backup/engine';
import { backupEnvironment } from '../../src/backup/config';
import { isExcludedAuditEvent, sanitizeAudit } from '../../src/backup/sanitize';
import { getDashboard } from '../../src/backup/health';
import { FakeDrive } from './fakeDrive';
import { actorOf, applyEnv, createProject, enable, ENV, fullRun, installDrive, q, resetDatabase, runToEnd, seedBase } from './helpers';

/**
 * Deeper coverage of the safety properties: tombstones and guards, snapshot consistency, generation ordering,
 * lease fencing, retry, retention pins, deleted-project records and fail-closed identity / folder checks.
 */
const D1 = '2026-11-28';
const D2 = '2026-11-29';
const projectFile = (code: string, name: string) => `Projects/${code} - ${name}/project-data.json`;

let drive: FakeDrive;
let admin: any;
let engineer: any;

const PROTECTED = ['Project', 'Client', 'WorkPackage', 'Quotation', 'QuotationItem', 'Budget', 'BudgetRevision', 'Expense', 'ExpenseHistory',
  'LabourRecord', 'MaterialRecord', 'MaterialHistory', 'ClientPayment', 'ProjectUpdate', 'ProjectAssignment', 'User', 'AuditLog'];
const BACKUP_TABLES = ['BackupState', 'BackupIncarnation', 'BackupRun', 'BackupSnapshot', 'BackupSnapshotChunk', 'BackupRunItem',
  'BackupUploadIntent', 'BackupFileRecord', 'BackupDriveFolder', 'ProjectBackupState', 'DailyBackup', 'BackupTombstone', 'BackupAnomaly'];

const driveWrites = () => drive.calls.filter((c) => c.method !== 'GET');

beforeAll(() => applyEnv());
afterAll(() => vi.restoreAllMocks());
beforeEach(async () => {
  applyEnv();
  delete process.env.BACKUP_EXPECTED_DB_IDENTITY;
  delete process.env.BACKUP_PRODUCTION_ROOT_FOLDER_ID;
  delete process.env.BACKUP_MAX_ITEM_ATTEMPTS;
  await resetDatabase();
  drive = new FakeDrive();
  installDrive(drive);
  ({ admin, engineer } = await seedBase());
});

/** A project with at least one row in every project-owned table. */
async function richProject(code: string) {
  const p = await createProject(admin.id, code, `Rich ${code}`);
  const wp = await prisma.workPackage.create({ data: { projectId: p.id, packageName: `WP-${code}` } });
  const budget = (await prisma.budget.findFirst({ where: { projectId: p.id } }))!;
  await prisma.budgetRevision.create({ data: { budgetId: budget.id, previousBudget: 100000, newBudget: 110000, increaseAmount: 10000, reason: 'Scope', changedById: admin.id } });
  const exp = (await prisma.expense.findFirst({ where: { projectId: p.id } }))!;
  await prisma.expense.update({ where: { id: exp.id }, data: { workPackageId: wp.id } });
  await prisma.expenseHistory.create({ data: { expenseId: exp.id, action: 'CREATED', changedById: admin.id, changedByName: 'Owner Admin', changedByRole: 'ADMIN' } });
  await prisma.labourRecord.create({ data: { projectId: p.id, recordedById: admin.id, workDate: new Date(), tradeType: 'Mason', totalWage: 900 } });
  const mat = await prisma.materialRecord.create({ data: { projectId: p.id, recordedById: admin.id, materialCategory: 'Cement', materialName: 'OPC 53', supplierName: 'Supplier',
    quantity: 10, unit: 'bag', unitPrice: 400, totalCost: 4000, purchaseDate: new Date(), deliveryDate: new Date() } });
  await prisma.materialHistory.create({ data: { materialRecordId: mat.id, action: 'CREATED', changedById: admin.id, changedByName: 'Owner Admin', changedByRole: 'ADMIN' } });
  await prisma.clientPayment.create({ data: { projectId: p.id, paymentDate: new Date(), amountReceived: 50000, milestoneName: 'Advance', receiptNumber: `R-${code}`, recordedById: admin.id } });
  await prisma.projectUpdate.create({ data: { projectId: p.id, submittedById: admin.id, workCompleted: 'Footing', workInProgress: 'Columns' } });
  await prisma.projectAssignment.create({ data: { projectId: p.id, userId: admin.id } });
  return p;
}

// ---------------------------------------------------------------------------------------------------------------
describe('Tombstones, cascades and guards', () => {
  it('a project delete writes one tombstone per cascaded row in every project-owned table', async () => {
    const p = await richProject('JB-R1');
    const expected: Record<string, number> = {};
    for (const [t, sql] of Object.entries({
      Project: `SELECT count(*)::int n FROM "Project" WHERE id=$1`, Client: `SELECT count(*)::int n FROM "Client" WHERE "projectId"=$1`,
      WorkPackage: `SELECT count(*)::int n FROM "WorkPackage" WHERE "projectId"=$1`, Quotation: `SELECT count(*)::int n FROM "Quotation" WHERE "projectId"=$1`,
      QuotationItem: `SELECT count(*)::int n FROM "QuotationItem" i JOIN "Quotation" q ON q.id=i."quotationId" WHERE q."projectId"=$1`,
      Budget: `SELECT count(*)::int n FROM "Budget" WHERE "projectId"=$1`,
      BudgetRevision: `SELECT count(*)::int n FROM "BudgetRevision" r JOIN "Budget" b ON b.id=r."budgetId" WHERE b."projectId"=$1`,
      Expense: `SELECT count(*)::int n FROM "Expense" WHERE "projectId"=$1`,
      ExpenseHistory: `SELECT count(*)::int n FROM "ExpenseHistory" h JOIN "Expense" e ON e.id=h."expenseId" WHERE e."projectId"=$1`,
      LabourRecord: `SELECT count(*)::int n FROM "LabourRecord" WHERE "projectId"=$1`, MaterialRecord: `SELECT count(*)::int n FROM "MaterialRecord" WHERE "projectId"=$1`,
      MaterialHistory: `SELECT count(*)::int n FROM "MaterialHistory" h JOIN "MaterialRecord" m ON m.id=h."materialRecordId" WHERE m."projectId"=$1`,
      ClientPayment: `SELECT count(*)::int n FROM "ClientPayment" WHERE "projectId"=$1`, ProjectUpdate: `SELECT count(*)::int n FROM "ProjectUpdate" WHERE "projectId"=$1`,
      ProjectAssignment: `SELECT count(*)::int n FROM "ProjectAssignment" WHERE "projectId"=$1`,
    })) expected[t] = (await q(sql, [p.id]))[0].n;
    for (const [t, n] of Object.entries(expected)) expect(n, t).toBeGreaterThan(0);

    await prisma.project.delete({ where: { id: p.id } });
    const got = await q(`SELECT "tableName", count(*)::int n, bool_and("projectId" = $1) ok FROM "BackupTombstone" WHERE "eventKind" = 'ROW_DELETED' GROUP BY 1`, [p.id]);
    const byTable = Object.fromEntries(got.map((r) => [r.tableName, r.n]));
    expect(byTable).toEqual(expected);
    expect(got.every((r) => r.ok)).toBe(true);
    // the full final row state is kept (financial values included)
    const [pay] = await q(`SELECT "rowData" FROM "BackupTombstone" WHERE "tableName" = 'ClientPayment'`);
    expect(pay.rowData.amountReceived).toBe(50000);
  });

  it('a rolled-back delete leaves no tombstone and no data change', async () => {
    const p = await richProject('JB-R2');
    const c = await pgPool.connect();
    try {
      await c.query('BEGIN');
      await c.query(`DELETE FROM "Project" WHERE id = $1`, [p.id]);
      expect((await c.query(`SELECT count(*)::int n FROM "BackupTombstone"`)).rows[0].n).toBeGreaterThan(10);
      await c.query('ROLLBACK');
    } finally {
      c.release();
    }
    expect(await q(`SELECT 1 FROM "BackupTombstone"`)).toHaveLength(0);
    expect(await prisma.project.count({ where: { id: p.id } })).toBe(1);
    expect(await prisma.materialHistory.count()).toBe(1);
  });

  it('a failing tombstone aborts the whole cascade (nothing deleted)', async () => {
    const p = await richProject('JB-R3');
    const c = await pgPool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL session_replication_role = replica');
      await c.query(`UPDATE "BackupState" SET "incarnationId" = ''`);
      await c.query('SET LOCAL session_replication_role = origin');
      await expect(c.query(`DELETE FROM "Project" WHERE id = $1`, [p.id])).rejects.toThrow(/INCARNATION_MISSING/);
      await c.query('ROLLBACK');
    } finally {
      c.release();
    }
    expect(await prisma.project.count()).toBe(1);
    expect(await prisma.expenseHistory.count()).toBe(1);
  });

  it('deleting the same row id twice in one transaction yields two distinct events; replaying an event id is rejected', async () => {
    const p = await createProject(admin.id, 'JB-R4');
    const c = await pgPool.connect();
    try {
      await c.query('BEGIN');
      const row = (await c.query(`SELECT * FROM "Expense" WHERE "projectId" = $1`, [p.id])).rows[0];
      await c.query(`DELETE FROM "Expense" WHERE id = $1`, [row.id]);
      await c.query(`INSERT INTO "Expense" SELECT * FROM json_populate_record(NULL::"Expense", $1::json)`, [JSON.stringify(row)]);
      await c.query(`DELETE FROM "Expense" WHERE id = $1`, [row.id]);
      await c.query('COMMIT');
    } finally {
      c.release();
    }
    const ev = await q(`SELECT "eventId", "occurrence" FROM "BackupTombstone" WHERE "tableName" = 'Expense' ORDER BY "ordinal"`);
    expect(ev).toHaveLength(2);
    expect(ev[0].eventId).not.toBe(ev[1].eventId);
    const cols = (await q(`SELECT column_name FROM information_schema.columns WHERE table_name = 'BackupTombstone' AND is_nullable = 'NO' AND column_default IS NULL`)).map((r) => r.column_name);
    const src = (await q(`SELECT * FROM "BackupTombstone" ORDER BY "ordinal" LIMIT 1`))[0];
    const vals = cols.map((col) => (col === 'id' ? `${src.id}-replay` : src[col]));
    await expect(q(`INSERT INTO "BackupTombstone" (${cols.map((x) => `"${x}"`).join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})`,
      vals.map((v) => (v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v)))).rejects.toThrow(/duplicate key|unique/i);
  });

  it('AuditLog tombstones drop IP, user agent and e-mail', async () => {
    const a = await prisma.auditLog.create({ data: { action: 'X', entityType: 'PROJECT', userId: admin.id, userEmail: 'owner@jb.test', ipAddress: '10.1.1.1', userAgent: 'UA', details: 'd' } });
    await prisma.auditLog.delete({ where: { id: a.id } });
    const [t] = await q(`SELECT "rowData" FROM "BackupTombstone" WHERE "tableName" = 'AuditLog'`);
    expect(JSON.stringify(t.rowData)).not.toMatch(/10\.1\.1\.1|owner@jb\.test|"UA"/);
    expect(t.rowData.action).toBe('X');
  });

  it('TRUNCATE is refused on every protected and backup table (plain and CASCADE)', async () => {
    for (const t of [...PROTECTED, ...BACKUP_TABLES]) {
      await expect(pgPool.query(`TRUNCATE "${t}" CASCADE`), t).rejects.toThrow(/TRUNCATE_BLOCKED/);
    }
    expect(await prisma.user.count()).toBe(2);
  });

  it('ledgers are append-only and run/state tables refuse deletes', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-R5');
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');
    await prisma.project.deleteMany({});
    for (const t of ['BackupTombstone', 'BackupIncarnation', 'BackupFileRecord']) {
      const [col] = await q(`SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position LIMIT 1`, [t]);
      await expect(pgPool.query(`UPDATE "${t}" SET "${col.column_name}" = "${col.column_name}"`), t).rejects.toThrow(/APPEND_ONLY/);
      await expect(pgPool.query(`DELETE FROM "${t}"`), t).rejects.toThrow(/APPEND_ONLY/);
    }
    for (const t of ['BackupState', 'BackupRun', 'BackupSnapshot', 'BackupRunItem', 'BackupUploadIntent']) {
      await expect(pgPool.query(`DELETE FROM "${t}"`), t).rejects.toThrow(/DELETE_BLOCKED/);
    }
  });

  it('installs exactly 70 triggers and runs refuse to start when any is missing', async () => {
    const [n] = await q(`SELECT count(*)::int n FROM pg_trigger WHERE tgname LIKE 'jb_backup%' AND NOT tgisinternal`);
    expect(n.n).toBe(70);
    await enable(admin);
    await pgPool.query(`DROP TRIGGER jb_backup_tombstone ON "MaterialHistory"`);
    const before = driveWrites().length;
    const r = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', backupDate: null });
    expect(r).toMatchObject({ status: 'FAILED', errorCode: 'TOMBSTONE_PROTECTION_MISSING' });
    expect(driveWrites().length).toBe(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Snapshot consistency, ordering, fencing, retry and retention', () => {
  it('the daily file and every project file of a run come from the same snapshot and agree row for row', async () => {
    await enable(admin);
    await richProject('JB-S1');
    await richProject('JB-S2');
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');
    const daily = drive.json(`Daily Complete Backups/2026/11/${D1}.json`);
    for (const code of ['JB-S1', 'JB-S2']) {
      const f = drive.json(projectFile(code, `Rich ${code}`));
      expect(f.manifest.snapshotId).toBe(daily.manifest.snapshotId);
      expect(f.manifest.generation).toBe(daily.manifest.generation);
      const pid = f.data.project[0].id;
      for (const section of ['expenses', 'labourRecords', 'materialRecords', 'clientPayments']) {
        expect(f.data[section], section).toEqual(daily.data[section].filter((r: any) => r.projectId === pid));
      }
    }
  });

  it('an older generation retried after a newer one was accepted is superseded, never written', async () => {
    await enable(admin);
    const p = await createProject(admin.id, 'JB-O1', 'Order');
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');

    // Run A (generation g): its project upload fails permanently.
    await prisma.expense.create({ data: { projectId: p.id, submittedById: admin.id, category: 'FOOD', expenseDate: new Date(), amount: 101, paidToVendor: 'A', description: 'A' } });
    process.env.BACKUP_MAX_ITEM_ATTEMPTS = '1';
    drive.addFault({ match: (m, u) => m === 'PATCH' && u.pathname.startsWith('/upload/drive/v3/files/'), mode: 'http500' });
    const a = await fullRun(D2);
    delete process.env.BACKUP_MAX_ITEM_ATTEMPTS;
    expect(a.end.status).toBe('COMPLETED_WITH_ERRORS');

    // Run B (generation g+1) succeeds.
    await prisma.expense.create({ data: { projectId: p.id, submittedById: admin.id, category: 'FOOD', expenseDate: new Date(), amount: 202, paidToVendor: 'B', description: 'B' } });
    const b = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', backupDate: null });
    expect((await runToEnd(b.runId)).status).toBe('COMPLETED');
    const accepted = Number((await q(`SELECT "acceptedGeneration"::int g FROM "ProjectBackupState" WHERE "projectId" = $1`, [p.id]))[0].g);
    const revs = drive.path(projectFile('JB-O1', 'Order'))!.revisions;

    // Retrying A must not regress the project file.
    const retried = await retryRun(a.end.runId, actorOf(admin));
    expect((await runToEnd(retried.runId)).status).toBe('COMPLETED');
    const [item] = await q(`SELECT "status" FROM "BackupRunItem" WHERE "runId" = $1 AND "itemKind" = 'PROJECT_DATA'`, [a.end.runId]);
    expect(item.status).toBe('SUPERSEDED');
    const f = drive.json(projectFile('JB-O1', 'Order'));
    expect(f.manifest.generation).toBe(accepted);
    expect(f.data.expenses.some((e: any) => e.amount === 202)).toBe(true);
    expect(drive.path(projectFile('JB-O1', 'Order'))!.revisions).toBe(revs);
  });

  it('a worker that lost its lease mid-upload cannot record acceptance; the new holder completes the run', async () => {
    await enable(admin);
    const p = await createProject(admin.id, 'JB-F1', 'Fence');
    const r = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', backupDate: null });
    let stolen = false;
    DriveClient.setFetchForTests((async (u: any, init: any) => {
      const url = new URL(typeof u === 'string' ? u : u.url);
      if (!stolen && url.pathname === '/upload/drive/v3/files' && (init?.method || 'GET') === 'POST') {
        stolen = true; // another worker takes over while this request is in flight
        await q(`UPDATE "BackupRun" SET "leaseToken" = "leaseToken" + 100, "leaseOwner" = 'other', "leaseExpiresAt" = (now() AT TIME ZONE 'UTC') + interval '1 hour' WHERE "id" = $1`, [r.runId]);
      }
      return drive.fetch(u, init);
    }) as any);
    const slice = await driveRun(r.runId, { owner: 'old-worker' });
    expect(stolen).toBe(true);
    expect(slice.terminal).toBe(false);
    expect(await q(`SELECT 1 FROM "BackupFileRecord"`)).toHaveLength(0);
    expect(await q(`SELECT 1 FROM "BackupRunItem" WHERE "runId" = $1 AND "status" = 'VERIFIED'`, [r.runId])).toHaveLength(0);

    DriveClient.setFetchForTests(drive.fetch as any);
    await q(`UPDATE "BackupRun" SET "leaseExpiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 second' WHERE "id" = $1`, [r.runId]);
    expect((await runToEnd(r.runId)).status).toBe('COMPLETED');
    expect(Number((await q(`SELECT "acceptedGeneration"::int g FROM "ProjectBackupState" WHERE "projectId" = $1`, [p.id]))[0].g)).toBeGreaterThan(0);
    expect(drive.byName('project-data.json')).toHaveLength(1);
  });

  it('retry keeps the same snapshot and date after transient failures exhaust attempts', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-T1', 'Retry');
    process.env.BACKUP_MAX_ITEM_ATTEMPTS = '1';
    for (let i = 0; i < 3; i++) drive.addFault({ match: (m, u) => m === 'POST' && u.pathname === '/upload/drive/v3/files', mode: 'http500' });
    const first = await fullRun(D1);
    delete process.env.BACKUP_MAX_ITEM_ATTEMPTS;
    expect(first.end.status).toBe('COMPLETED_WITH_ERRORS');
    const [snap] = await q(`SELECT r."snapshotId", s."generation"::int g FROM "BackupRun" r JOIN "BackupSnapshot" s ON s.id = r."snapshotId" WHERE r.id = $1`, [first.end.runId]);
    drive.faults = [];
    const re = await retryRun(first.end.runId, actorOf(admin));
    expect(re.runId).toBe(first.end.runId);
    expect((await runToEnd(re.runId)).status).toBe('COMPLETED');
    const daily = drive.json(`Daily Complete Backups/2026/11/${D1}.json`);
    expect(daily.manifest).toMatchObject({ snapshotId: snap.snapshotId, generation: snap.g, backupDate: D1 });
    expect(drive.json(projectFile('JB-T1', 'Retry')).manifest.snapshotId).toBe(snap.snapshotId);
  });

  it('retention never purges chunks that an unfinished run or an unverified daily still needs', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-P1', 'Pinned');
    const r = await startRun({ runType: 'SCHEDULED', triggeredBy: 'AUTOMATION', backupDate: D1 }); // captured, nothing uploaded
    await q(`UPDATE "BackupSnapshotChunk" SET "createdAt" = now() - interval '90 days'`);
    const before = (await q(`SELECT count(*)::int n FROM "BackupSnapshotChunk"`))[0].n;
    await purgeRetention();
    expect((await q(`SELECT count(*)::int n FROM "BackupSnapshotChunk"`))[0].n).toBe(before);
    await expect(q(`DELETE FROM "BackupSnapshotChunk"`)).rejects.toThrow(/CHUNK_PINNED/);
    expect((await runToEnd(r.runId)).status).toBe('COMPLETED');
  });

  it('records a project created and deleted between two backups from its tombstones alone', async () => {
    await enable(admin);
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');
    const p = await richProject('JB-D1');
    await prisma.project.delete({ where: { id: p.id } });
    expect((await fullRun(D2)).end.status).toBe('COMPLETED');
    const rec = drive.json('Projects/JB-D1 - Rich JB-D1/deleted-project-record.json');
    expect(rec.manifest).toMatchObject({ artifactKind: 'DELETED_PROJECT', projectId: p.id });
    expect(rec.manifest.completeness).toMatchObject({ projectTombstone: true, lastBackupAvailable: false });
    expect(rec.data.reconstruction.sections.clientPayments[0]).toMatchObject({ source: 'tombstone' });
    expect(drive.byName('project-data.json')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Privacy: account-activity audit events are never exported', () => {
  it('classifies excluded and business audit events correctly', () => {
    for (const a of ['LOGIN', 'LOGOUT', 'PASSWORD_CHANGE_SELF', 'PASSWORD_RESET_BY_ADMIN', 'GOOGLE_DRIVE_CONNECTED', 'GOOGLE_DRIVE_FOLDER_SELECTED', 'EXPORT_ALL_DATA', 'LOGIN_FAILED']) {
      expect(isExcludedAuditEvent({ action: a, entityType: 'USER' }), a).toBe(true);
    }
    expect(isExcludedAuditEvent({ action: 'ANYTHING', entityType: 'GOOGLE_DRIVE' })).toBe(true);
    expect(isExcludedAuditEvent({ action: 'ANYTHING', entityType: 'EXPORT' })).toBe(true);
    for (const a of ['PROJECT_CREATE', 'EXPENSE_APPROVE', 'PAYMENT_CONFIRMED', 'ENGINEER_UPDATE', 'QUOTATION_ACCEPT', 'LABOUR_WAGE_DISBURSE']) {
      expect(isExcludedAuditEvent({ action: a, entityType: 'PROJECT' }), a).toBe(false);
    }
  });

  it('daily and project files omit login/logout/password/Google Drive/export events but keep business audit events', async () => {
    await enable(admin);
    const p = await createProject(admin.id, 'JB-A1', 'Audit');
    const mk = (action: string, entityType: string, entityId: string) => prisma.auditLog.create({ data: { action, entityType, entityId, userId: admin.id, userEmail: 'owner@jb.test', ipAddress: '10.9.9.9', userAgent: 'UA-X', details: action } });
    await mk('LOGIN', 'USER', admin.id);
    await mk('LOGOUT', 'USER', admin.id);
    await mk('PASSWORD_CHANGE_SELF', 'USER', admin.id);
    await mk('PASSWORD_RESET_BY_ADMIN', 'USER', engineer.id);
    await mk('GOOGLE_DRIVE_FOLDER_SELECTED', 'GOOGLE_DRIVE', 'conn');
    await mk('EXPORT_ALL_DATA', 'EXPORT', 'x');
    await mk('PROJECT_CREATE', 'PROJECT', p.id);
    await mk('EXPENSE_APPROVE', 'PROJECT', p.id);
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');
    const daily = drive.json(`Daily Complete Backups/2026/11/${D1}.json`);
    const project = drive.json(projectFile('JB-A1', 'Audit'));
    for (const doc of [daily, project]) {
      const text = JSON.stringify(doc);
      const actions = (doc.data.auditLogs as any[]).map((a) => a.action);
      for (const banned of ['LOGIN', 'LOGOUT', 'PASSWORD_CHANGE_SELF', 'PASSWORD_RESET_BY_ADMIN', 'GOOGLE_DRIVE_FOLDER_SELECTED', 'EXPORT_ALL_DATA']) expect(actions, banned).not.toContain(banned);
      expect(text).not.toMatch(/10\.9\.9\.9|UA-X|owner@jb\.test/);
    }
    expect((daily.data.auditLogs as any[]).map((a) => a.action)).toEqual(expect.arrayContaining(['PROJECT_CREATE', 'EXPENSE_APPROVE']));
    expect((project.data.auditLogs as any[]).map((a) => a.action).sort()).toEqual(['EXPENSE_APPROVE', 'PROJECT_CREATE']);
    // the manifest counts match what is actually in the file (nothing silently dropped from the counted set)
    expect(daily.manifest.sections.auditLogs.count).toBe(daily.data.auditLogs.length);
  });

  it('a deleted-project record does not resurrect excluded audit events from tombstones', async () => {
    await enable(admin);
    const p = await createProject(admin.id, 'JB-A2', 'AuditDel');
    await prisma.auditLog.create({ data: { action: 'LOGIN', entityType: 'USER', entityId: p.id, userId: admin.id } });
    await prisma.auditLog.create({ data: { action: 'PROJECT_CREATE', entityType: 'PROJECT', entityId: p.id, userId: admin.id } });
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');
    await prisma.auditLog.deleteMany({ where: { entityId: p.id } });
    await prisma.project.delete({ where: { id: p.id } });
    expect((await fullRun(D2)).end.status).toBe('COMPLETED');
    const rec = drive.json('Projects/JB-A2 - AuditDel/deleted-project-record.json');
    const audits = (rec.data.tombstones as any[]).filter((t) => t.tableName === 'AuditLog').map((t) => t.rowData.action);
    expect(audits).not.toContain('LOGIN');
    expect(JSON.stringify(rec)).not.toMatch(/"action":"LOGIN"/);
  });

  const ENGINEER_DETAILS = 'Admin Rajesh Kumar provisioned new Site Engineer account for Priya Sundaram (priya.sundaram@gmail.com), username priya.site01, mobile +91 90031 22784, with 2 initial project assignment(s).';
  const LEAKS = /priya\.sundaram|gmail\.com|p\*\*\*@|priya\.site01|90031\s?22784|\+91/i;

  it('removes (not masks) account e-mail, username and phone from ENGINEER_CREATE free text; keeps business wording', async () => {
    const row = { action: 'ENGINEER_CREATE', entityType: 'USER', entityId: 'u1', userEmail: 'admin@jb.test', details: ENGINEER_DETAILS,
      newValues: JSON.stringify({ fullName: 'Priya Sundaram', note: 'reach priya.sundaram@gmail.com or 90031-22784', login: 'priya.site01' }) };
    const out = sanitizeAudit(row, { usernames: ['priya.site01'] });
    const text = JSON.stringify(out);
    expect(text).not.toMatch(LEAKS);
    expect(out.details).toContain('Priya Sundaram');
    expect(out.details).toContain('Admin Rajesh Kumar');
    expect(out.details).toContain('[removed]');
    expect(out.details).not.toContain('***');
    // handle stored without a label word is still removed when it is a known username
    expect(sanitizeAudit({ action: 'ENGINEER_UPDATE', entityType: 'USER', details: 'profile of priya.site01 updated' }, { usernames: ['priya.site01'] }).details).toBe('profile of [removed] updated');
    // a capitalised word is not mistaken for the handle "admin"
    expect(sanitizeAudit({ action: 'ENGINEER_UPDATE', entityType: 'USER', details: 'Admin updated profile' }, { usernames: ['admin'] }).details).toBe('Admin updated profile');
  });

  it('matches known usernames case-insensitively as whole tokens, in details and reason, without eating ordinary words', () => {
    const ctx = { usernames: ['priya.site01', 'rajesh_k', 'meena', 'admin'] };
    const d = (details: string, reason?: string) => sanitizeAudit({ action: 'ENGINEER_UPDATE', entityType: 'USER', details, reason }, ctx);
    // lowercase, UPPERCASE, MiXeD case
    expect(d('profile of priya.site01 updated').details).toBe('profile of [removed] updated');
    expect(d('profile of PRIYA.SITE01 updated').details).toBe('profile of [removed] updated');
    expect(d('profile of Priya.Site01 updated').details).toBe('profile of [removed] updated');
    expect(d('handle RAJESH_K and rajesh_k and Rajesh_K').details).toBe('handle [removed] and [removed] and [removed]');
    // end of sentence / punctuation / quotes / parentheses
    expect(d('created priya.site01.').details).toBe('created [removed].');
    expect(d('login "PRIYA.SITE01", ok (priya.site01)').details).toBe('login "[removed]", ok ([removed])');
    // a bare word "login" is not a label: the next ordinary word is kept
    expect(d('login attempt failed; login: bob12; login id=bob12').details).toBe('login attempt failed; login: [removed]; login id=[removed]');
    // realistic ENGINEER_CREATE with the username in a different case than stored
    const real = d('Admin Rajesh Kumar provisioned new Site Engineer account for Priya Sundaram (PRIYA.SITE01) mobile 90031 22784 mail priya.sundaram@gmail.com');
    expect(real.details).toBe('Admin Rajesh Kumar provisioned new Site Engineer account for Priya Sundaram ([removed]) mobile [removed] mail [removed]');
    // username in reason, any case
    expect(d('x', 'requested by MEENA after reset').reason).toBe('requested by [removed] after reset');
    expect(d('x', 'handle priya.site01 disabled').reason).toBe('handle [removed] disabled');
    // plain-letter handle that is also a name: Title-case is kept (a person's name), lower/upper is removed
    expect(d('Meena Devi joined; meena logged; MEENA ok').details).toBe('Meena Devi joined; [removed] logged; [removed] ok');
    // whole tokens only: no partial-word, dotted-name or e-mail matches
    expect(d('meenakshi and rameena and meena.k and meena2').details).toBe('meenakshi and rameena and meena.k and meena2');
    expect(d('priya.site012 and xpriya.site01').details).toBe('priya.site012 and xpriya.site01');
    // everyday words that equal a handle are not redacted unless explicitly labelled
    expect(d('admin updated the Admin panel for the ADMIN team').details).toBe('admin updated the Admin panel for the ADMIN team');
    expect(d('username admin changed').details).toBe('username [removed] changed');
    // account e-mail, its domain and phone are always removed outright
    const pii = d('mail Priya.Sundaram@Gmail.com tel +91 90031 22784 alt 044-2345 6789').details as string;
    expect(pii).toBe('mail [removed] tel [removed] alt [removed]');
    expect(pii).not.toMatch(/gmail|sundaram|90031|2345|\*\*\*/i);
  });

  it('treats ENGINEER_CREATE as an account event even when the entity type is not USER', () => {
    expect(JSON.stringify(sanitizeAudit({ action: 'ENGINEER_CREATE', entityType: 'OTHER', details: ENGINEER_DETAILS }, { usernames: ['priya.site01'] }))).not.toMatch(LEAKS);
  });

  it('keeps client/business contact details in business-scoped audit events', () => {
    const out = sanitizeAudit({ action: 'QUOTATION_GENERATE', entityType: 'QUOTATION', details: 'Quote for Ravi (ravi@client.in, 9812345678)',
      newValues: { clientEmail: 'ravi@client.in', clientPhone: '9812345678', email: 'ravi@client.in', phone: '9812345678' } }, { usernames: ['priya.site01'] });
    expect(out.newValues).toEqual({ clientEmail: 'ravi@client.in', clientPhone: '9812345678', email: 'ravi@client.in', phone: '9812345678' });
    expect(String(out.details)).toContain('9812345678');
    expect(String(out.details)).not.toContain('[removed]');
    // business events are never touched by username scrubbing, whatever the case
    const biz = sanitizeAudit({ action: 'PAYMENT_CONFIRMED', entityType: 'PROJECT', details: 'Received from MEENA Constructions (accounts@meena.co.in, +91 98123 45678)', reason: 'confirm meena payment' }, { usernames: ['meena'] });
    expect(biz.details).toBe('Received from MEENA Constructions (a***@meena.co.in, +91 98123 45678)');
    expect(biz.reason).toBe('confirm meena payment');
  });

  it('daily file, project file and deleted-project record contain no account e-mail, domain, username or phone', async () => {
    await enable(admin);
    await prisma.user.update({ where: { id: engineer.id }, data: { username: 'priya.site01' } });
    const p = await createProject(admin.id, 'JB-A3', 'AuditPII');
    await prisma.auditLog.create({ data: { action: 'ENGINEER_CREATE', entityType: 'USER', entityId: p.id, userId: admin.id, userEmail: 'admin@jb.test', ipAddress: '10.8.8.8', details: ENGINEER_DETAILS } });
    await prisma.auditLog.create({ data: { action: 'ENGINEER_CREATE', entityType: 'USER', entityId: engineer.id, userId: admin.id, details: ENGINEER_DETAILS } });
    await prisma.auditLog.create({ data: { action: 'PROJECT_CREATE', entityType: 'PROJECT', entityId: p.id, userId: admin.id, details: 'created' } });
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');
    const daily = drive.json(`Daily Complete Backups/2026/11/${D1}.json`);
    const project = drive.json(projectFile('JB-A3', 'AuditPII'));
    for (const doc of [daily, project]) {
      const engineerEvents = (doc.data.auditLogs as any[]).filter((a) => a.action === 'ENGINEER_CREATE');
      expect(engineerEvents.length).toBeGreaterThan(0);
      expect(engineerEvents[0].details).toContain('Priya Sundaram');
      expect(JSON.stringify(doc)).not.toMatch(LEAKS);
    }
    await prisma.auditLog.deleteMany({ where: { entityId: p.id } });
    await prisma.project.delete({ where: { id: p.id } });
    expect((await fullRun(D2)).end.status).toBe('COMPLETED');
    const rec = drive.json('Projects/JB-A3 - AuditPII/deleted-project-record.json');
    const daily2 = drive.json(`Daily Complete Backups/2026/11/${D2}.json`);
    // deleted audit rows are carried as tombstones (in the daily file); they must be redacted too
    const tomb = (daily2.data.tombstones as any[]).filter((t) => t.tableName === 'AuditLog' && t.rowData.action === 'ENGINEER_CREATE');
    expect(tomb.length).toBeGreaterThan(0);
    expect(tomb[0].rowData.details).toContain('Priya Sundaram');
    expect(JSON.stringify(rec)).not.toMatch(LEAKS);
    expect(JSON.stringify(daily2)).not.toMatch(LEAKS);
  });
});

// ---------------------------------------------------------------------------------------------------------------
describe('Fail-closed identity and folder protection', () => {
  it('without BACKUP_ENVIRONMENT nothing is written and enable is refused', async () => {
    delete process.env.BACKUP_ENVIRONMENT;
    expect(backupEnvironment()).toBe('unset');
    await expect(enableBackups(actorOf(admin))).rejects.toMatchObject({ code: 'BACKUP_ENVIRONMENT_UNSET' });
    expect(drive.calls).toHaveLength(0);
  });

  it('sandbox mode is refused when NODE_ENV=production', () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(backupEnvironment()).toBe('unset');
    } finally {
      process.env.NODE_ENV = prev;
    }
  });

  it('production mode on a database without a Neon identity: enable, runs and automation never touch Drive', async () => {
    process.env.BACKUP_ENVIRONMENT = 'production';
    process.env.BACKUP_EXPECTED_DB_IDENTITY = 'neon:tenant:timeline:jb_backup_test';
    await createProject(admin.id, 'JB-I1');
    await expect(enableBackups(actorOf(admin))).rejects.toMatchObject({ code: 'IDENTITY_UNVERIFIABLE' });
    await q(`UPDATE "BackupState" SET "enabled" = true, "boundIdentityHash" = 'forged' WHERE "id" = 'PRIMARY'`);
    const r = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', backupDate: null });
    expect(r).toMatchObject({ status: 'FAILED', errorCode: 'IDENTITY_UNVERIFIABLE' });
    const auto = await request(app).post('/api/backup/automation/nightly').set('X-Backup-Automation-Token', ENV.BACKUP_AUTOMATION_TOKEN);
    expect(auto.body.data.status).toBe('FAILED');
    expect(drive.calls).toHaveLength(0);
    expect(await q(`SELECT 1 FROM "BackupSnapshot"`)).toHaveLength(0);
  });

  it('a copy of the database (different identity, same Drive token) is refused before any Drive call', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-I2');
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');
    await q(`UPDATE "BackupState" SET "boundIdentityHash" = 'identity-of-the-original-database' WHERE "id" = 'PRIMARY'`);
    drive.calls = [];
    const r = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', backupDate: null });
    expect(r).toMatchObject({ status: 'FAILED', errorCode: 'IDENTITY_MISMATCH' });
    expect(drive.calls).toHaveLength(0);
  });

  it('a Drive backup tree stamped by another database is refused', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-I3');
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');
    drive.path('Projects')!.appProperties.jbDbIdentity = 'some-other-database';
    drive.calls = [];
    const r = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', backupDate: null });
    expect(r).toMatchObject({ status: 'FAILED', errorCode: 'DRIVE_IDENTITY_MISMATCH' });
    expect(driveWrites()).toHaveLength(0);
  });

  it('sandbox refuses the production Drive folder', async () => {
    process.env.BACKUP_PRODUCTION_ROOT_FOLDER_ID = drive.rootId;
    await expect(enableBackups(actorOf(admin))).rejects.toMatchObject({ code: 'SANDBOX_USES_PRODUCTION_FOLDER' });
    expect(driveWrites()).toHaveLength(0);
    delete process.env.BACKUP_PRODUCTION_ROOT_FOLDER_ID;
  });

  it('a changed root folder stops runs instead of writing to the old or the new folder', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-I4');
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');
    drive.files.set('NEWROOT', { id: 'NEWROOT', name: 'Other', mimeType: 'application/vnd.google-apps.folder', parents: [], content: null, appProperties: {}, trashed: false, revisions: 0 });
    await prisma.googleDriveConnection.update({ where: { singletonKey: 'PRIMARY' }, data: { rootFolderId: 'NEWROOT' } });
    drive.calls = [];
    const r = await startRun({ runType: 'MANUAL', triggeredBy: 'ADMIN', backupDate: null });
    expect(r).toMatchObject({ status: 'FAILED', errorCode: 'DRIVE_ROOT_CHANGED' });
    await expect(enableBackups(actorOf(admin))).rejects.toMatchObject({ code: 'DRIVE_ROOT_CHANGED' });
    expect(driveWrites()).toHaveLength(0);
    const pf = await preflight({ requireEnabled: true, checkDrive: true });
    expect(pf.code).toBe('DRIVE_ROOT_CHANGED');
    const dash = await getDashboard({ includeDriveChecks: true });
    expect(dash.configuration.preflight).toMatchObject({ ok: false, code: 'DRIVE_ROOT_CHANGED' });
    expect(dash.components.configuration).toBe('CRITICAL');
    expect(dash.overall).toBe('CRITICAL');
  });

  it('a fresh database will not adopt a Drive folder that already holds backups', async () => {
    await enable(admin);
    await createProject(admin.id, 'JB-I5');
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');
    // New database, same Google account and folder (drive keeps the files).
    await resetDatabase();
    installDrive(drive);
    ({ admin } = await seedBase());
    drive.calls = [];
    await expect(enableBackups(actorOf(admin))).rejects.toMatchObject({ code: 'DRIVE_FOLDER_IN_USE' });
    expect(driveWrites()).toHaveLength(0);
    expect(drive.byName('Projects')).toHaveLength(1);
  });
});

import fs from 'fs';
import path from 'path';
import { vi } from 'vitest';
import { pgPool, prisma } from '../../src/lib/prisma';
import { GoogleDriveAuthService } from '../../src/services/googleDriveAuth.service';
import { DriveClient } from '../../src/backup/drive';
import { driveRun, enableBackups, startRun } from '../../src/backup/engine';
import { FakeDrive } from './fakeDrive';

export const MIGRATION = fs.readFileSync(path.resolve(__dirname, '../../prisma/manual-migrations/2026-11-30_backup_foundation.sql'), 'utf8');

const ALL_TABLES = ['BackupAnomaly', 'BackupFileRecord', 'BackupUploadIntent', 'BackupRunItem', 'BackupSnapshotChunk', 'BackupSnapshot',
  'BackupRun', 'BackupDriveFolder', 'DailyBackup', 'ProjectBackupState', 'BackupTombstone', 'BackupState', 'BackupIncarnation',
  'MaterialHistory', 'ExpenseHistory', 'BudgetRevision', 'QuotationItem', 'ClientPayment', 'LabourRecord', 'MaterialRecord', 'Expense',
  'Budget', 'Quotation', 'WorkPackage', 'ProjectAssignment', 'ProjectUpdate', 'SystemAlert', 'Client', 'Project', 'AuditLog',
  'GoogleOAuthState', 'GoogleDriveConnection', 'SequenceCounter', 'Session', 'User'];

/** Test-only reset: superuser + session_replication_role=replica bypasses the protective triggers locally. */
export async function resetDatabase() {
  const c = await pgPool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    for (const t of ALL_TABLES) await c.query(`DELETE FROM "${t}"`);
    await c.query('COMMIT');
    await c.query(MIGRATION); // re-seeds BackupState + first incarnation (idempotent)
  } finally {
    c.release();
  }
}

export const ENV = {
  BACKUP_ENVIRONMENT: 'sandbox',
  BACKUP_RETRY_BASE_MS: '1',
  BACKUP_DRIVE_TIMEOUT_MS: '5000',
  BACKUP_SLICE_MS: '60000',
  BACKUP_AUTOMATION_TOKEN: 'test-automation-token-0123456789abcdef0123456789',
};

export function applyEnv() {
  Object.assign(process.env, ENV);
}

export function installDrive(drive: FakeDrive) {
  DriveClient.setFetchForTests(drive.fetch as any);
  vi.spyOn(GoogleDriveAuthService, 'getValidAccessToken').mockResolvedValue('sandbox-access-token');
}

export async function seedBase() {
  const admin = await prisma.user.create({ data: { fullName: 'Owner Admin', email: 'owner@jb.test', username: 'owner', passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHQ$aGFzaGhhc2g', role: 'ADMIN', phone: '9000000001' } });
  const engineer = await prisma.user.create({ data: { fullName: 'Site Eng', email: 'eng@jb.test', username: 'eng', passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHQ$aGFzaGhhc2g', role: 'SITE_ENGINEER', phone: '9000000002' } });
  await prisma.session.create({ data: { userId: admin.id, token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJvd25lciJ9.c2lnbmF0dXJlc2lnbmF0dXJl', expiresAt: new Date(Date.now() + 3600_000) } });
  await prisma.googleDriveConnection.create({
    data: { googleEmail: 'sandbox@example.com', encryptedRefreshToken: 'v1.AAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB.CCCCCCCCCC', scope: 'https://www.googleapis.com/auth/drive.file',
      status: 'CONNECTED', rootFolderId: 'ROOTFOLDER0001', rootFolderName: 'ERP-Files', folderAccessStatus: 'VERIFIED', rootFolderVerifiedAt: new Date() },
  });
  return { admin, engineer };
}

export async function createProject(adminId: string, code: string, name = `Project ${code}`) {
  const p = await prisma.project.create({
    data: {
      projectCode: code, projectName: name, siteAddress: '12 Site Road', plannedStartDate: new Date('2026-01-01'), plannedEndDate: new Date('2026-12-31'), createdById: adminId,
      client: { create: { name: `Client ${code}`, phone: '9876543210', email: `client-${code.toLowerCase()}@clientco.in`, billingAddress: 'Client Street', gstinOrPan: '33ABCDE1234F1Z5' } },
      budgets: { create: { totalAllocatedBudget: 100000, targetProfitMargin: 15 } },
    },
  });
  await prisma.quotation.create({ data: { projectId: p.id, quotationNumber: `Q-${code}`, grandTotal: 120000, items: { create: [{ itemDescription: 'Cement', unit: 'bag', quantity: 10, unitRate: 400, totalAmount: 4000 }] } } });
  await prisma.expense.create({ data: { projectId: p.id, submittedById: adminId, category: 'FUEL', expenseDate: new Date(), amount: 500, paidToVendor: 'Fuel Co', description: 'Diesel' } });
  return p;
}

export const actorOf = (u: { id: string; email: string }) => ({ userId: u.id, userEmail: u.email, userRole: 'ADMIN' });

export async function runToEnd(runId: string, maxSlices = 60) {
  let last: any;
  for (let i = 0; i < maxSlices; i++) {
    last = await driveRun(runId, { owner: 'test' });
    if (last.terminal) return last;
    if (last.waiting && last.errorCode) return last;
    await new Promise((r) => setTimeout(r, 5));
  }
  return last;
}

export async function fullRun(date: string) {
  const r = await startRun({ runType: 'SCHEDULED', triggeredBy: 'AUTOMATION', backupDate: date });
  if (r.status === 'FAILED') return { start: r, end: r };
  return { start: r, end: await runToEnd(r.runId) };
}

export async function enable(admin: { id: string; email: string }) {
  await enableBackups(actorOf(admin));
}

export async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pgPool.query(sql, params as any[])).rows as T[];
}

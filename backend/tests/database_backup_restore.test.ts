import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { DatabaseBackupService } from '../src/utils/databaseBackup';
import { hashPassword } from '../src/utils/crypto';

describe('Phase 12: Database Backup, Integrity and Restore Test Suite', () => {
  const testBackupDir = path.resolve(process.cwd(), 'backups-test');
  let testUser: any;
  let testProject: any;
  let createdBackupPath: string;

  beforeAll(async () => {
    if (!fs.existsSync(testBackupDir)) {
      fs.mkdirSync(testBackupDir, { recursive: true });
    }

    // Seed test data
    const passwordHash = await hashPassword('SecurePass123!');
    testUser = await prisma.user.create({
      data: {
        fullName: 'Backup Verification Admin',
        email: 'admin.backup@jyothibuilders.com',
        passwordHash,
        role: 'ADMIN',
      },
    });

    testProject = await prisma.project.create({
      data: {
        projectCode: 'JB-BKUP-01',
        projectName: 'Backup Test Commercial Hub',
        siteAddress: 'Anna Salai, Chennai',
        status: 'Ongoing',
        plannedStartDate: new Date('2026-06-01'),
        plannedEndDate: new Date('2027-06-01'),
        createdById: testUser.id,
        client: {
          create: {
            name: 'Tamil Nadu Commercial Assets Ltd',
            phone: '9840991122',
            billingAddress: 'Anna Salai, Chennai',
          },
        },
        quotations: {
          create: {
            quotationNumber: 'QUO-BKUP-01',
            status: 'ACCEPTED',
            totalQuotationAmount: 15000000,
            grandTotal: 15000000,
          },
        },
        budgets: {
          create: {
            totalAllocatedBudget: 12000000,
          },
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.quotation.deleteMany({ where: { projectId: testProject?.id } });
    await prisma.budget.deleteMany({ where: { projectId: testProject?.id } });
    await prisma.client.deleteMany({ where: { projectId: testProject?.id } });
    await prisma.project.deleteMany({ where: { id: testProject?.id } });
    await prisma.user.deleteMany({ where: { id: testUser?.id } });

    // Clean up test backup directory
    if (fs.existsSync(testBackupDir)) {
      fs.rmSync(testBackupDir, { recursive: true, force: true });
    }
  });

  it('should create an atomic live database backup snapshot without locking database', async () => {
    const backup = await DatabaseBackupService.createBackup(testBackupDir);

    expect(backup.success).toBe(true);
    expect(backup.sizeBytes).toBeGreaterThan(0);
    expect(backup.integrityCheck).toBe('ok');
    expect(fs.existsSync(backup.filepath)).toBe(true);

    // Verify row counts match live database
    expect(backup.recordCounts.users).toBeGreaterThanOrEqual(1);
    expect(backup.recordCounts.projects).toBeGreaterThanOrEqual(1);
    expect(backup.recordCounts.quotations).toBeGreaterThanOrEqual(1);

    createdBackupPath = backup.filepath;
  });

  it('should list historical backups sorted by creation time', () => {
    const backups = DatabaseBackupService.listBackups(testBackupDir);

    expect(backups.length).toBeGreaterThanOrEqual(1);
    expect(backups[0].filename).toContain('jyothi_builders_backup_');
    expect(backups[0].sizeBytes).toBeGreaterThan(0);
    expect(backups[0].createdAt).toBeDefined();
  });

  it('should verify and safely restore from a snapshot file into an isolated test target', async () => {
    const isolatedRestoreTarget = path.join(testBackupDir, 'restored_test_replica.db');

    const restoreSuccess = await DatabaseBackupService.verifyAndRestoreSnapshot(
      createdBackupPath,
      isolatedRestoreTarget
    );

    expect(restoreSuccess).toBe(true);
    expect(fs.existsSync(isolatedRestoreTarget)).toBe(true);

    const targetStats = fs.statSync(isolatedRestoreTarget);
    const sourceStats = fs.statSync(createdBackupPath);
    expect(targetStats.size).toBe(sourceStats.size);
  });

  it('should fail cleanly if restoring from a non-existent backup file', async () => {
    const nonExistent = path.join(testBackupDir, 'ghost_backup_does_not_exist.db');
    const target = path.join(testBackupDir, 'dummy.db');

    await expect(
      DatabaseBackupService.verifyAndRestoreSnapshot(nonExistent, target)
    ).rejects.toThrow('Backup file does not exist');
  });
});


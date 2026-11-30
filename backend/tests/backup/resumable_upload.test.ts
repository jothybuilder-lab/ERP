import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'crypto';
import { prisma } from '../../src/lib/prisma';
import { DriveClient } from '../../src/backup/drive';
import { FakeDrive } from './fakeDrive';
import { applyEnv, createProject, enable, fullRun, installDrive, q, resetDatabase, seedBase } from './helpers';

/**
 * Resumable uploads (files above BACKUP_MULTIPART_LIMIT_BYTES). The limit is lowered to 100 bytes so every backup
 * file goes through the resumable protocol. FakeDrive implements session start, chunk PUT with Content-Range, status
 * query (`bytes * /N` → 308 Range / 200) and session expiry.
 */
const D1 = '2026-11-28';
const D2 = '2026-11-29';
const isUploadPut = (m: string, u: URL) => m === 'PUT' && u.host === 'upload.fake';
const isSessionStart = (m: string, u: URL) => m === 'POST' && u.searchParams.get('uploadType') === 'resumable';
const FILE = 'Projects/JB-1 - Villa/project-data.json';

let drive: FakeDrive;
let admin: any;

beforeAll(() => applyEnv());
afterAll(() => vi.restoreAllMocks());
beforeEach(async () => {
  applyEnv();
  process.env.BACKUP_MULTIPART_LIMIT_BYTES = '100';
  await resetDatabase();
  drive = new FakeDrive();
  installDrive(drive);
  ({ admin } = await seedBase());
  await enable(admin);
});
afterEach(() => {
  delete process.env.BACKUP_MULTIPART_LIMIT_BYTES;
});

function assertNoDuplicates() {
  const names = [...drive.files.values()].filter((f) => !f.trashed).map((f) => `${f.parents.join(',')}/${f.name}`);
  expect(new Set(names).size).toBe(names.length);
}

async function assertManifestMatchesContent(path: string) {
  const f = drive.path(path)!;
  expect(f).toBeTruthy();
  const sha = crypto.createHash('sha256').update(f.content!).digest('hex');
  expect(f.appProperties.jbSha256).toBe(sha);
  const rec = await q(`SELECT "artifactSha256" AS sha256 FROM "BackupFileRecord" WHERE "driveFileId" = $1 ORDER BY "verifiedAt" DESC LIMIT 1`, [f.id]);
  expect(rec[0]?.sha256).toBe(sha);
}

describe('Resumable uploads', () => {
  it('resumes an interrupted create from the committed offset (no restart, no duplicate)', async () => {
    await createProject(admin.id, 'JB-1', 'Villa');
    drive.addFault({ match: isUploadPut, mode: 'partial' });
    const { end } = await fullRun(D1);
    expect(end.status).toBe('COMPLETED');
    // partial PUT + status query + resumed PUT for the interrupted file
    const puts = drive.calls.filter((c) => c.method === 'PUT').length;
    const files = [...drive.files.values()].filter((f) => f.content).length;
    expect(puts).toBe(files + 2);
    assertNoDuplicates();
    await assertManifestMatchesContent(FILE);
    expect(drive.json(FILE).manifest.generation).toBeGreaterThan(0);
  });

  it('treats an upload whose final response was lost as complete (status query returns the file)', async () => {
    await createProject(admin.id, 'JB-1', 'Villa');
    drive.addFault({ match: isUploadPut, mode: 'apply-then-fail' });
    const { end } = await fullRun(D1);
    expect(end.status).toBe('COMPLETED');
    assertNoDuplicates();
    await assertManifestMatchesContent(FILE);
    const ambiguous = await q(`SELECT count(*)::int AS n FROM "BackupUploadIntent" WHERE "state" = 'AMBIGUOUS'`);
    expect(ambiguous[0].n).toBe(0);
  });

  it('reconciles an expired session through the upload intent and the pre-generated id', async () => {
    await createProject(admin.id, 'JB-1', 'Villa');
    drive.addFault({ match: isUploadPut, mode: 'expire-session' });
    const { end } = await fullRun(D1);
    expect(end.status).toBe('COMPLETED');
    assertNoDuplicates();
    await assertManifestMatchesContent(FILE);
    await assertManifestMatchesContent(`Daily Complete Backups/2026/11/${D1}.json`);
    const items = await q(`SELECT "status" FROM "BackupRunItem" WHERE "runId" = $1`, [end.runId]);
    expect(items.every((i: any) => ['VERIFIED', 'UNCHANGED'].includes(i.status))).toBe(true);
  });

  it('retries after a failed session start (nothing was created)', async () => {
    await createProject(admin.id, 'JB-1', 'Villa');
    drive.addFault({ match: isSessionStart, mode: 'http500' });
    drive.addFault({ match: isSessionStart, mode: 'drop-before' });
    const { end } = await fullRun(D1);
    expect(end.status).toBe('COMPLETED');
    assertNoDuplicates();
    await assertManifestMatchesContent(FILE);
  });

  it('resumes an interrupted in-place update; the file keeps its id and gets exactly one new revision', async () => {
    const p = await createProject(admin.id, 'JB-1', 'Villa');
    expect((await fullRun(D1)).end.status).toBe('COMPLETED');
    const before = drive.path(FILE)!;
    const { id, revisions } = before;
    await prisma.expense.create({ data: { projectId: p.id, submittedById: admin.id, category: 'FOOD', expenseDate: new Date(), amount: 77, paidToVendor: 'x', description: 'resumable update' } });
    drive.addFault({ match: (m, u) => isUploadPut(m, u) && [...drive.sessions.values()].some((s) => s.target === id && !s.done), mode: 'partial' });
    expect((await fullRun(D2)).end.status).toBe('COMPLETED');
    const after = drive.path(FILE)!;
    expect(after.id).toBe(id);
    expect(after.revisions).toBe(revisions + 1);
    expect(drive.json(FILE).data.expenses.some((e: any) => e.amount === 77)).toBe(true);
    assertNoDuplicates();
    await assertManifestMatchesContent(FILE);
  });

  it('client: gives up as AMBIGUOUS (never as success) when the session cannot be completed', async () => {
    const saved = DriveClient.resumeAttempts;
    DriveClient.resumeAttempts = 2;
    try {
      for (let i = 0; i < 5; i++) drive.addFault({ match: isUploadPut, mode: 'partial' });
      const [id] = await DriveClient.generateIds(1);
      await expect(
        DriveClient.createFile({ id, name: 'x.json', parentId: drive.rootId, content: Buffer.alloc(500, 'a'), appProperties: { jbApp: 'jb-erp-backup' } })
      ).rejects.toMatchObject({ kind: 'AMBIGUOUS' });
      expect(drive.files.has(id)).toBe(false);
    } finally {
      DriveClient.resumeAttempts = saved;
      drive.faults = [];
    }
  });
});

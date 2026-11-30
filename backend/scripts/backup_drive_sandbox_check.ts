/**
 * REAL Google Drive compatibility check for the backup engine — SANDBOX ACCOUNT ONLY.
 *
 *   cd backend
 *   NODE_ENV=development BACKUP_ENVIRONMENT=sandbox BACKUP_PRODUCTION_ROOT_FOLDER_ID=<production ERP-Files id> \
 *   DATABASE_URL=postgresql://…@localhost:…/<local db> DIRECT_URL=<same> npx tsx scripts/backup_drive_sandbox_check.ts
 *
 * Preconditions: the local ERP is connected (Stage 1 OAuth) to a SEPARATE Google account and a sandbox folder was
 * picked. The script refuses a non-local database, a missing/identical production folder id, and non-sandbox mode.
 *
 * It verifies, against the real Drive API and the drive.file scope, what FakeDrive cannot prove:
 *   1. files.generateIds + create with a pre-generated id (multipart);
 *   2. a second create with the same id is rejected (409/400 "already exists") — no duplicate file;
 *   3. appProperties round-trip, md5Checksum (and sha256Checksum when returned) match the uploaded bytes;
 *   4. in-place multipart update keeps the id and creates a new revision;
 *   5. resumable create with a pre-generated id, a session status query (`bytes * /N`) and completion;
 *   6. contentRestrictions readOnly on a daily-style file and that an update is then refused;
 *   7. about.storageQuota is readable.
 * Everything it creates lives in one new folder "jb-backup-sandbox-check-<timestamp>" inside the sandbox folder.
 * Nothing is deleted (the system never deletes on Drive); remove that folder by hand afterwards.
 */
import crypto from 'crypto';
import '../src/lib/loadEnv';
import { prisma } from '../src/lib/prisma';
import { GoogleDriveAuthService } from '../src/services/googleDriveAuth.service';
import { DriveClient, DriveError } from '../src/backup/drive';
import { backupEnvironment, productionRootFolderId } from '../src/backup/config';

const results: Array<{ check: string; ok: boolean; detail: string }> = [];
const record = (check: string, ok: boolean, detail = '') => {
  results.push({ check, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${check}${detail ? ` — ${detail}` : ''}`);
};
const md5 = (b: Buffer) => crypto.createHash('md5').update(b).digest('hex');
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

async function main() {
  const host = new URL(process.env.DATABASE_URL || 'postgres://unset/x').hostname;
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) throw new Error(`Refusing: DATABASE_URL host "${host}" is not local.`);
  if (backupEnvironment() !== 'sandbox') throw new Error('Refusing: BACKUP_ENVIRONMENT must be "sandbox" (and NODE_ENV not production).');
  const prodRoot = productionRootFolderId();
  if (!prodRoot) throw new Error('Refusing: set BACKUP_PRODUCTION_ROOT_FOLDER_ID so the production folder can be excluded.');
  const conn = await prisma.googleDriveConnection.findUnique({ where: { singletonKey: 'PRIMARY' } });
  if (!conn || conn.status !== 'CONNECTED' || !conn.rootFolderId) throw new Error('Connect the sandbox Google account and pick a sandbox folder in the local ERP first.');
  if (conn.rootFolderId === prodRoot) throw new Error('Refusing: the connected folder is the production ERP-Files folder.');
  await GoogleDriveAuthService.getValidAccessToken();
  console.log(`Sandbox account: ${conn.googleEmail} · folder: ${conn.rootFolderName}\n`);

  const about = await DriveClient.about();
  record('about.storageQuota readable', about.usage >= 0, `limit=${about.limit ?? 'unlimited'} usage=${about.usage}`);

  const [folderId, fileId, resId, roId] = await DriveClient.generateIds(4);
  record('files.generateIds', [folderId, fileId, resId, roId].every(Boolean));
  await DriveClient.createFolder({ id: folderId, name: `jb-backup-sandbox-check-${Date.now()}`, parentId: conn.rootFolderId, appProperties: { jbApp: 'jb-erp-backup', jbKind: 'SANDBOX_CHECK' } });
  const folder = await DriveClient.getFile(folderId);
  record('create folder with pre-generated id', folder?.id === folderId && (folder.parents || []).includes(conn.rootFolderId));

  const c1 = Buffer.from(JSON.stringify({ check: 1, at: new Date().toISOString() }));
  const props = { jbApp: 'jb-erp-backup', jbKind: 'SANDBOX_CHECK', jbSha256: sha(c1), jbMd5: md5(c1), jbGeneration: '1' };
  await DriveClient.createFile({ id: fileId, name: 'multipart.json', parentId: folderId, content: c1, appProperties: props });
  const f1 = await DriveClient.getFile(fileId);
  record('multipart create with pre-generated id', f1?.id === fileId);
  record('md5Checksum matches uploaded bytes', f1?.md5Checksum === md5(c1), `drive=${f1?.md5Checksum}`);
  record('sha256Checksum (optional)', !f1?.sha256Checksum || f1.sha256Checksum === sha(c1), f1?.sha256Checksum ? 'matches' : 'not returned by Drive (engine downloads and hashes instead)');
  record('appProperties round-trip', f1?.appProperties?.jbSha256 === props.jbSha256 && f1?.appProperties?.jbGeneration === '1');
  record('download returns identical bytes', sha(await DriveClient.download(fileId)) === sha(c1));

  try {
    await DriveClient.createFile({ id: fileId, name: 'multipart.json', parentId: folderId, content: c1, appProperties: props });
    record('re-create with same id is rejected (no duplicate)', false, 'second create unexpectedly succeeded');
  } catch (err) {
    record('re-create with same id is rejected (no duplicate)', err instanceof DriveError && err.kind === 'CONFLICT', err instanceof DriveError ? `${err.kind} ${err.status}` : String(err));
  }
  const children = await DriveClient.listChildren(folderId, "name = 'multipart.json'");
  record('exactly one file with that name', children.length === 1, `found ${children.length}`);

  const c2 = Buffer.from(JSON.stringify({ check: 2, at: new Date().toISOString() }));
  const rev1 = f1?.headRevisionId;
  await DriveClient.updateFile({ id: fileId, content: c2, appProperties: { ...props, jbSha256: sha(c2), jbMd5: md5(c2), jbGeneration: '2' } });
  const f2 = await DriveClient.getFile(fileId);
  record('multipart in-place update keeps id, new revision', f2?.id === fileId && f2?.md5Checksum === md5(c2) && f2?.headRevisionId !== rev1);

  const prevLimit = process.env.BACKUP_MULTIPART_LIMIT_BYTES;
  process.env.BACKUP_MULTIPART_LIMIT_BYTES = '1024';
  try {
    const big = Buffer.from(JSON.stringify({ check: 'resumable', pad: 'x'.repeat(300_000) }));
    await DriveClient.createFile({ id: resId, name: 'resumable.json', parentId: folderId, content: big, appProperties: { jbApp: 'jb-erp-backup', jbKind: 'SANDBOX_CHECK' } });
    const fr = await DriveClient.getFile(resId);
    record('resumable create with pre-generated id', fr?.id === resId && fr?.md5Checksum === md5(big), `size=${fr?.size}`);
    const big2 = Buffer.from(JSON.stringify({ check: 'resumable-update', pad: 'y'.repeat(300_000) }));
    await DriveClient.updateFile({ id: resId, content: big2, appProperties: { jbGeneration: '2' } });
    const fr2 = await DriveClient.getFile(resId);
    record('resumable in-place update', fr2?.md5Checksum === md5(big2));
  } finally {
    if (prevLimit === undefined) delete process.env.BACKUP_MULTIPART_LIMIT_BYTES;
    else process.env.BACKUP_MULTIPART_LIMIT_BYTES = prevLimit;
  }

  const c3 = Buffer.from(JSON.stringify({ check: 'readonly' }));
  await DriveClient.createFile({ id: roId, name: 'readonly.json', parentId: folderId, content: c3, appProperties: { jbApp: 'jb-erp-backup', jbKind: 'SANDBOX_CHECK' } });
  try {
    await DriveClient.updateMetadata(roId, { contentRestrictions: [{ readOnly: true, reason: 'Immutable daily backup (sandbox check)' }] });
    try {
      await DriveClient.updateFile({ id: roId, content: Buffer.from('{"changed":true}'), appProperties: {} });
      record('contentRestrictions readOnly blocks updates', false, 'update succeeded despite restriction');
    } catch (err) {
      record('contentRestrictions readOnly blocks updates', err instanceof DriveError && err.kind === 'DEFINITE', err instanceof DriveError ? `${err.kind} ${err.status}` : String(err));
    }
  } catch (err) {
    record('contentRestrictions readOnly can be set (best effort)', false, err instanceof Error ? err.message : String(err));
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed. Created folder id ${folderId} (remove it manually).`);
  if (failed.length) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error('Sandbox check aborted:', e instanceof Error ? e.message : e);
    process.exitCode = 2;
  })
  .finally(() => prisma.$disconnect());

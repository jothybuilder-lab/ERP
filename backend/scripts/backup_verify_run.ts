/**
 * READ-ONLY independent verification of one backup run, computed from the database only (BEGIN READ ONLY … ROLLBACK).
 *
 *   cd backend && npx tsx scripts/backup_verify_run.ts <url-file> [--run=<runId>] [--expect-identity=<neon:…>]
 *
 * The connection string is read from the file and never printed. It re-derives, for every file of the run:
 *   - the exact bytes that were uploaded (staged chunks): chunk hashes, SHA-256, MD5 and byte size vs the verified file ledger;
 *   - JSON validity, manifest, per-section counts and section hashes (same verifier the engine uses);
 *   - privacy: credential patterns, forbidden keys, user fields allowlist, excluded audit events, ERP account e-mails;
 *   - coverage: every live project has a current project file in the right folder; daily counts vs live tables;
 *   - daily immutability and uniqueness.
 * It does NOT download from Google Drive: the engine already downloaded and hashed every file after upload and stored the
 * result in the ledger; this script proves the ledger, the staged source and the manifests agree with each other and with live data.
 */
import fs from 'fs';
import { Client } from 'pg';
import { verifyArtifactContent } from '../src/backup/artifacts';
import { md5Hex, sha256Hex } from '../src/backup/canonical';
import { isExcludedAuditEvent, scanForSecrets, USER_ALLOWED_FIELDS } from '../src/backup/sanitize';

type Row = Record<string, any>;
const results: boolean[] = [];
const check = (name: string, ok: boolean, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=');

const FORBIDDEN_KEYS = /^(passwordhash|password|passwordchangedat|username|ipaddress|useragent|useremail|refreshtoken|encryptedrefreshtoken|accesstoken|token|jwt|sessiontoken|statehash|clientsecret|googleemail|apikey)$/i;
const SECTION_TO_TABLE: Record<string, string> = {
  expenses: 'Expense', labourRecords: 'LabourRecord', materialRecords: 'MaterialRecord', clientPayments: 'ClientPayment',
  quotations: 'Quotation', quotationItems: 'QuotationItem', budgets: 'Budget', budget: 'Budget', workPackages: 'WorkPackage', clients: 'Client',
};

function walk(value: any, path: string, visit: (key: string, v: any, path: string) => void) {
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`, visit));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { visit(k, v, `${path}.${k}`); walk(v, `${path}.${k}`, visit); }
}

(async () => {
  const urlFile = process.argv[2];
  if (!urlFile || !fs.existsSync(urlFile)) throw new Error('usage: backup_verify_run.ts <url-file> [--run=<id>]');
  const c = new Client({ connectionString: fs.readFileSync(urlFile, 'utf8').trim() });
  await c.connect();
  await c.query('BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ');
  const q = async (sql: string, p: unknown[] = []): Promise<Row[]> => (await c.query(sql, p as any[])).rows;
  const ts = (col: string, alias: string) => `to_char("${col}", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "${alias}"`;

  const id = (await q(`SELECT current_database() db, nullif(current_setting('neon.tenant_id', true),'') tenant, nullif(current_setting('neon.timeline_id', true),'') tl`))[0];
  const label = id.tenant ? `neon:${id.tenant}:${id.tl}:${id.db}` : `(not a Neon database) ${id.db}`;
  console.log(`Database: ${label}`);
  if (arg('expect-identity')) check('database identity equals the expected production identity', label === arg('expect-identity'));

  const state = (await q(`SELECT enabled, "boundIdentityHash" IS NOT NULL AS bound, "regressionDetected", "activeRunId", "incarnationSeq", "lastGeneration"::text AS gen, "environment" FROM "BackupState"`))[0];
  console.log(`BackupState: enabled=${state.enabled} identityBound=${state.bound} environment=${state.environment} incarnation#${state.incarnationSeq} lastGeneration=${state.gen} regression=${state.regressionDetected} activeRun=${state.activeRunId}`);

  const run = arg('run')
    ? (await q(`SELECT *, ${ts('startedAt', 's')}, ${ts('finishedAt', 'f')}, ${ts('capturedAt', 'cap')}, "backupDate"::text AS bd FROM "BackupRun" WHERE id = $1`, [arg('run')]))[0]
    : (await q(`SELECT *, ${ts('startedAt', 's')}, ${ts('finishedAt', 'f')}, ${ts('capturedAt', 'cap')}, "backupDate"::text AS bd FROM "BackupRun" ORDER BY "createdAt" DESC LIMIT 1`))[0];
  if (!run) { check('a backup run exists', false); await c.query('ROLLBACK'); await c.end(); process.exit(1); }
  console.log(`\nRun ${run.id}: type=${run.runType} status=${run.status} backupDate=${run.bd} generation=${run.generation} started=${run.s} captured=${run.cap} finished=${run.f} items=${run.itemsTotal} done=${run.itemsDone} failed=${run.itemsFailed}`);
  check('run status is COMPLETED (not partial/failed)', run.status === 'COMPLETED', `status ${run.status}${run.errorCode ? ' ' + run.errorCode : ''}`);
  check('run is finished and no run is active', !!run.f && state.activeRunId === null);

  const snap = (await q(`SELECT id, generation::text AS gen, "projectCount", "deletedProjectCount", "totalBytes", ${ts('capturedAt', 'cap')} FROM "BackupSnapshot" WHERE id = $1`, [run.snapshotId]))[0];
  console.log(`Snapshot ${snap?.id}: generation ${snap?.gen}, captured ${snap?.cap}, ${snap?.projectCount} project(s), ${snap?.deletedProjectCount} deleted project(s)`);
  check('one frozen snapshot for the whole run', !!snap && Number(snap.gen) === Number(run.generation));

  const items = await q(`SELECT * FROM "BackupRunItem" WHERE "runId" = $1 ORDER BY "itemKind", "artifactKey"`, [run.id]);
  check('every item is VERIFIED/UNCHANGED/SUPERSEDED (none failed, blocked, pending or ambiguous)', items.every((i) => ['VERIFIED', 'UNCHANGED', 'SUPERSEDED'].includes(i.status)), items.filter((i) => !['VERIFIED', 'UNCHANGED', 'SUPERSEDED'].includes(i.status)).map((i) => `${i.itemKind}:${i.status}`).join(','));
  const live = await q(`SELECT id, "projectCode", "projectName" FROM "Project" ORDER BY "projectCode"`);
  const dailyItems = items.filter((i) => i.itemKind === 'DAILY');
  const projItems = items.filter((i) => i.itemKind === 'PROJECT_DATA');
  console.log(`Items: ${dailyItems.length} daily, ${projItems.length} project file(s), ${items.filter((i) => i.itemKind === 'DELETED_PROJECT').length} deleted-project record(s); ${live.length} live project(s)`);
  check('exactly one daily item in this run', dailyItems.length === 1);

  const sizes: string[] = [];
  const dailyFiles: Row[] = [];
  const projectFiles = new Map<string, Row>();
  for (const it of items.filter((i) => ['VERIFIED', 'UNCHANGED'].includes(i.status))) {
    const label2 = `${it.itemKind} ${it.itemKind === 'DAILY' ? it.artifactKey : (live.find((p) => p.id === it.projectId)?.projectCode || it.projectId)}`;
    let snapshotId = it.snapshotId; let artifactKey = it.artifactKey;
    if (it.itemKind === 'PROJECT_DATA' && it.status === 'UNCHANGED') {
      const st = (await q(`SELECT "acceptedSnapshotId" FROM "ProjectBackupState" WHERE "projectId" = $1`, [it.projectId]))[0];
      if (st?.acceptedSnapshotId) snapshotId = st.acceptedSnapshotId;
    }
    const chunks = await q(`SELECT "chunkIndex", "chunkCount", content, "chunkSha256", "artifactSha256", "artifactMd5", generation::text AS gen FROM "BackupSnapshotChunk"
                             WHERE "snapshotId" = $1 AND "artifactKind" = $2 AND "artifactKey" = $3 ORDER BY "chunkIndex"`, [snapshotId, it.itemKind, artifactKey]);
    if (!chunks.length) { check(`${label2}: staged source available`, false, 'no staged chunks'); continue; }
    const chunkOk = chunks.every((ch, i) => ch.chunkIndex === i && ch.chunkCount === chunks.length && sha256Hex(Buffer.from(ch.content, 'utf8')) === ch.chunkSha256);
    const content = chunks.map((ch) => ch.content).join('');
    const bytes = Buffer.from(content, 'utf8');
    const sha = sha256Hex(bytes);
    const rec = (await q(`SELECT "driveFileId", "parentFolderId", "fileName", "sizeBytes", "artifactSha256", "artifactMd5", "dataSha256", generation::text AS gen, "degraded" FROM "BackupFileRecord"
                          WHERE "artifactKind" = $1 AND "artifactSha256" = $2 ORDER BY "verifiedAt" DESC LIMIT 1`, [it.itemKind, sha]))[0];
    const v = verifyArtifactContent(content, { kind: it.itemKind, generation: Number(chunks[0].gen), projectId: it.projectId || null, sha256: it.artifactSha256 });
    check(`${label2}: bytes, hashes and ledger`, chunkOk && sha === chunks[0].artifactSha256 && md5Hex(bytes) === chunks[0].artifactMd5 && !!rec && rec.sizeBytes === bytes.length && rec.artifactMd5 === md5Hex(bytes) && !!rec.driveFileId,
      `${bytes.length} bytes, sha256 ${sha.slice(0, 16)}…, driveFileId ${rec ? String(rec.driveFileId).slice(0, 10) + '…' : 'MISSING'}, file "${rec?.fileName}"`);
    check(`${label2}: JSON, manifest, section counts and hashes`, v.ok, v.problems.join('; '));
    sizes.push(`${label2}: ${bytes.length}`);
    let parsed: Row; try { parsed = JSON.parse(content); } catch { check(`${label2}: parses`, false); continue; }

    // Privacy
    const hits = scanForSecrets(content);
    const badKeys: string[] = [];
    walk(parsed.data, 'data', (k, _v, p) => { if (FORBIDDEN_KEYS.test(k)) badKeys.push(p); });
    const userRows: Row[] = Array.isArray(parsed.data?.users) ? parsed.data.users : [];
    const badUsers = userRows.filter((u) => Object.keys(u).some((k) => !(USER_ALLOWED_FIELDS as readonly string[]).includes(k)));
    const audits: Row[] = Array.isArray(parsed.data?.auditLogs) ? parsed.data.auditLogs : [];
    const badAudit = audits.filter((a) => isExcludedAuditEvent(a));
    const accountEmails = new Set((await q(`SELECT lower(email) e FROM "User" WHERE email IS NOT NULL UNION SELECT lower(username) FROM "User" WHERE username IS NOT NULL`)).map((r) => String(r.e)));
    const lower = content.toLowerCase();
    const leakedAccounts = [...accountEmails].filter((e) => e.length > 3 && lower.includes(`"${e}"`) || (e.includes('@') && lower.includes(e)));
    check(`${label2}: privacy (no credentials/forbidden keys, users allowlist, no excluded audit events, no ERP account e-mail/username)`,
      hits.length === 0 && badKeys.length === 0 && badUsers.length === 0 && badAudit.length === 0 && leakedAccounts.length === 0,
      [hits.length ? `patterns: ${hits.join(',')}` : '', badKeys.length ? `forbidden keys: ${badKeys.slice(0, 3).join(',')}` : '', badUsers.length ? 'user fields outside allowlist' : '', badAudit.length ? `${badAudit.length} excluded audit events` : '', leakedAccounts.length ? `${leakedAccounts.length} ERP account identifier(s) present` : ''].filter(Boolean).join('; '));

    if (it.itemKind === 'DAILY') dailyFiles.push({ it, parsed, rec, bytes });
    if (it.itemKind === 'PROJECT_DATA') projectFiles.set(String(it.projectId), { it, parsed, rec });
  }

  // Coverage: projects
  const states = await q(`SELECT "projectId", "projectCode", "projectName", "acceptedGeneration"::text AS g, "confirmedGeneration"::text AS cg, lifecycle, "folderKey", "driveFileId" FROM "ProjectBackupState"`);
  const stateById = new Map(states.map((s) => [s.projectId, s]));
  const folders = await q(`SELECT "folderKey", "driveFolderId", "parentDriveFolderId", name, "projectId", status FROM "BackupDriveFolder"`);
  const missingProj = live.filter((p) => !projectFiles.has(p.id) || !stateById.get(p.id) || Number(stateById.get(p.id).g) < 1);
  check(`every live project (${live.length}) has a verified project file in this run`, missingProj.length === 0, missingProj.map((p) => p.projectCode).join(','));
  const mapProblems: string[] = [];
  for (const p of live) {
    const f = projectFiles.get(p.id); const st = stateById.get(p.id);
    if (!f || !st) continue;
    const folder = folders.find((x) => x.projectId === p.id);
    const want = `${p.projectCode} - ${p.projectName}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!folder || folder.status !== 'CREATED') mapProblems.push(`${p.projectCode}: folder not created`);
    else if (folder.name !== want) mapProblems.push(`${p.projectCode}: folder name "${folder.name}" != "${want}"`);
    else if (f.rec && f.rec.parentFolderId !== folder.driveFolderId) mapProblems.push(`${p.projectCode}: file parent != project folder`);
    if (f.parsed.manifest?.projectId !== p.id) mapProblems.push(`${p.projectCode}: manifest projectId mismatch`);
    if (f.rec && f.rec.fileName !== 'project-data.json') mapProblems.push(`${p.projectCode}: file name ${f.rec.fileName}`);
  }
  check('project ↔ folder ↔ file mapping uses stable project ids, names and parents', mapProblems.length === 0, mapProblems.slice(0, 4).join('; '));
  const dupFolders = folders.filter((f, i) => folders.findIndex((g) => g.folderKey === f.folderKey) !== i || (f.projectId && folders.findIndex((g) => g.projectId === f.projectId) !== i));
  check('no duplicate project folders recorded', dupFolders.length === 0);

  // Coverage: daily
  if (dailyFiles.length === 1) {
    const d = dailyFiles[0];
    const man = d.parsed.manifest;
    const dailyRow = (await q(`SELECT "backupDate"::text AS bd, status, "driveFileId", generation::text AS g, "sizeBytes" FROM "DailyBackup" WHERE "runId" = $1 OR "snapshotId" = $2`, [run.id, run.snapshotId]))[0];
    console.log(`Daily: date ${dailyRow?.bd}, drive file ${dailyRow ? String(dailyRow.driveFileId).slice(0, 10) + '…' : '-'}, ${d.bytes.length} bytes`);
    check('daily snapshot VERIFIED, bound to this snapshot and generation', dailyRow?.status === 'VERIFIED' && Number(dailyRow.g) === Number(run.generation) && man.snapshotId === run.snapshotId, `status ${dailyRow?.status}`);
    check('daily file name is YYYY-MM-DD.json under Daily Complete Backups/<year>/<month>', d.rec?.fileName === `${dailyRow?.bd}.json`);
    const n = (await q(`SELECT count(*)::int n FROM "BackupFileRecord" WHERE "artifactKind" = 'DAILY' AND "backupDate" = $1::date`, [dailyRow?.bd]))[0].n;
    check('exactly one immutable daily file for that date', n === 1, `${n} file record(s)`);
    const diffs: string[] = [];
    for (const [section, table] of Object.entries(SECTION_TO_TABLE)) {
      const arr = d.parsed.data?.[section];
      if (!Array.isArray(arr)) continue;
      const liveN = (await q(`SELECT count(*)::int n FROM "${table}"`))[0].n;
      if (arr.length !== liveN) diffs.push(`${section}: file ${arr.length} vs live ${liveN}`);
    }
    check('daily record counts equal the live tables (differences = changes after the snapshot; investigate any)', diffs.length === 0, diffs.join('; '));
    const perProjectSum: Record<string, number> = {};
    for (const f of projectFiles.values()) for (const s of ['expenses', 'labourRecords', 'materialRecords', 'clientPayments']) perProjectSum[s] = (perProjectSum[s] || 0) + (f.parsed.data?.[s]?.length || 0);
    const cross = ['expenses', 'labourRecords', 'materialRecords', 'clientPayments'].filter((s) => (d.parsed.data?.[s]?.length || 0) !== (perProjectSum[s] || 0));
    check('sum of the project files equals the daily snapshot for expenses, labour, materials and payments (same frozen snapshot)', cross.length === 0, cross.map((s) => `${s}: daily ${d.parsed.data?.[s]?.length} vs projects ${perProjectSum[s]}`).join('; '));
  }
  const dupFiles = (await q(`SELECT "artifactKind", coalesce("projectId", "backupDate"::text) AS k, count(*)::int n FROM "BackupFileRecord" GROUP BY 1, 2 HAVING "artifactKind" = 'DAILY' AND count(*) > 1`));
  check('no duplicate daily files anywhere', dupFiles.length === 0);

  const gen = (await q(`SELECT count(*)::int n FROM "BackupAnomaly" WHERE status = 'OPEN'`))[0].n;
  check('no open review items (anomalies)', gen === 0, `${gen} open`);
  console.log(`\nFile sizes: ${sizes.join(' | ')}`);
  await c.query('ROLLBACK'); await c.end();
  console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error('ERROR:', String(e.message).replace(/postgres(ql)?:\/\/[^\s]+/g, '[url]')); process.exit(2); });

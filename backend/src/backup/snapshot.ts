import crypto from 'crypto';
import {
  BuiltArtifact,
  buildDailyArtifact,
  buildDeletedProjectArtifact,
  buildProjectArtifact,
  LastBackupInput,
  Row,
  SnapshotData,
  SnapshotIndex,
  SnapshotMeta,
} from './artifacts';
import { sha256Hex } from './canonical';
import { backupConfig } from './config';
import { Db, isSerializationFailure, toNum, ts, withTx } from './db';
import { probeIdentity } from './identity';
import { isExcludedAuditEvent, sanitizeAudit, sanitizeDeep, sanitizeHistory, sanitizeTombstone, sanitizeUser } from './sanitize';

/** Timestamp columns serialized by to_jsonb() have no zone; they are stored in UTC by Prisma. */
const TS_KEY_RE = /(At|Date|Until)$/;
const NAIVE_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/;

function normalizeTimestamps(row: Row): Row {
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'string' && TS_KEY_RE.test(k) && NAIVE_TS_RE.test(v)) row[k] = `${v}Z`;
  }
  return row;
}

async function loadTable(db: Db, table: string, columns = 't'): Promise<Row[]> {
  const sql = columns === 't'
    ? `SELECT to_jsonb(t) AS r FROM "${table}" t ORDER BY t."id"`
    : `SELECT jsonb_build_object(${columns}) AS r FROM "${table}" t ORDER BY t."id"`;
  const { rows } = await db.query<{ r: Row }>(sql);
  return rows.map((x) => normalizeTimestamps(x.r));
}

async function loadSnapshotData(db: Db): Promise<SnapshotData> {
  const userCols = `'id', t."id", 'fullName', t."fullName", 'role', t."role", 'isActive', t."isActive", 'createdAt', t."createdAt", 'updatedAt', t."updatedAt"`;
  const [projects, clients, workPackages, quotations, quotationItems, budgets, budgetRevisions, expenses,
    expenseHistory, labourRecords, materialRecords, materialHistory, clientPayments, progressUpdates,
    projectAssignments, systemAlerts, users, auditLogs] = [
    await loadTable(db, 'Project'), await loadTable(db, 'Client'), await loadTable(db, 'WorkPackage'),
    await loadTable(db, 'Quotation'), await loadTable(db, 'QuotationItem'), await loadTable(db, 'Budget'),
    await loadTable(db, 'BudgetRevision'), await loadTable(db, 'Expense'), await loadTable(db, 'ExpenseHistory'),
    await loadTable(db, 'LabourRecord'), await loadTable(db, 'MaterialRecord'), await loadTable(db, 'MaterialHistory'),
    await loadTable(db, 'ClientPayment'), await loadTable(db, 'ProjectUpdate'), await loadTable(db, 'ProjectAssignment'),
    await loadTable(db, 'SystemAlert'), await loadTable(db, 'User', userCols), await loadTable(db, 'AuditLog'),
  ];
  // Account usernames (current users and users seen only in tombstones) so they can be removed from audit free text.
  const handles = await db.query<{ u: string | null }>(
    `SELECT "username" AS u FROM "User" WHERE "username" IS NOT NULL
     UNION SELECT t."rowData"->>'username' FROM "BackupTombstone" t WHERE t."tableName" = 'User' AND t."rowData"->>'username' IS NOT NULL`);
  const redaction = { usernames: handles.rows.map((h) => h.u).filter((u): u is string => !!u) };
  const tomb = await db.query<{ r: Row }>(`SELECT to_jsonb(t) AS r FROM "BackupTombstone" t ORDER BY t."ordinal"`);
  const tombstones = tomb.rows.map((x) => {
    const r = normalizeTimestamps(x.r);
    if (r.rowData && typeof r.rowData === 'object') normalizeTimestamps(r.rowData);
    r.ordinal = String(r.ordinal);
    r.txid = String(r.txid);
    return sanitizeTombstone(r, redaction);
  }).filter((t) => !(t.tableName === 'AuditLog' && isExcludedAuditEvent(t.rowData as Record<string, unknown>)));

  const deep = (rows: Row[]) => rows.map((r) => sanitizeDeep(r) as Row);
  return {
    projects: deep(projects),
    clients: deep(clients),
    workPackages: deep(workPackages),
    quotations: deep(quotations),
    quotationItems: deep(quotationItems),
    budgets: deep(budgets),
    budgetRevisions: deep(budgetRevisions),
    expenses: deep(expenses),
    expenseHistory: expenseHistory.map(sanitizeHistory),
    labourRecords: deep(labourRecords),
    materialRecords: deep(materialRecords),
    materialHistory: materialHistory.map(sanitizeHistory),
    clientPayments: deep(clientPayments),
    progressUpdates: deep(progressUpdates),
    projectAssignments: deep(projectAssignments),
    systemAlerts: deep(systemAlerts),
    users: users.map(sanitizeUser),
    auditLogs: auditLogs.filter((a) => !isExcludedAuditEvent(a)).map((a) => sanitizeAudit(a, redaction)),
    tombstones,
  };
}

/** Reassembles a staged artifact and verifies every chunk hash and the whole-artifact hash. */
export async function loadStagedArtifact(db: Db, snapshotId: string, kind: string, key: string): Promise<{
  content: string; sha256: string; md5: string; bytes: number; dataSha256: string;
} | null> {
  const { rows } = await db.query<Row>(
    `SELECT "chunkIndex", "chunkCount", "content", "chunkSha256", "artifactSha256", "artifactMd5", "artifactBytes", "dataSha256"
       FROM "BackupSnapshotChunk" WHERE "snapshotId" = $1 AND "artifactKind" = $2 AND "artifactKey" = $3 ORDER BY "chunkIndex"`,
    [snapshotId, kind, key]
  );
  if (!rows.length) return null;
  const count = rows[0].chunkCount;
  if (rows.length !== count) return null;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].chunkIndex !== i || sha256Hex(Buffer.from(rows[i].content, 'utf8')) !== rows[i].chunkSha256) return null;
  }
  const content = rows.map((r) => r.content).join('');
  const sha = sha256Hex(Buffer.from(content, 'utf8'));
  if (sha !== rows[0].artifactSha256) return null;
  return { content, sha256: sha, md5: rows[0].artifactMd5, bytes: rows[0].artifactBytes, dataSha256: rows[0].dataSha256 };
}

async function stageArtifact(db: Db, snapshotId: string, generation: number, a: BuiltArtifact): Promise<void> {
  const size = backupConfig.chunkChars;
  const parts: string[] = [];
  for (let i = 0; i < a.content.length; i += size) parts.push(a.content.slice(i, i + size));
  if (!parts.length) parts.push('');
  for (let i = 0; i < parts.length; i++) {
    await db.query(
      `INSERT INTO "BackupSnapshotChunk" ("id", "snapshotId", "generation", "artifactKind", "artifactKey", "projectId", "chunkIndex",
              "chunkCount", "content", "chunkSha256", "artifactSha256", "artifactMd5", "artifactBytes", "dataSha256", "createdAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [crypto.randomUUID(), snapshotId, generation, a.kind, a.key, a.projectId, i, parts.length, parts[i],
        sha256Hex(Buffer.from(parts[i], 'utf8')), a.sha256, a.md5, a.bytes, a.dataSha256, ts()]
    );
  }
}

export interface CaptureOptions {
  runId: string;
  /** IST date (YYYY-MM-DD) whose daily backup this run claims; null for project-only runs. */
  backupDate: string | null;
}

export interface CaptureResult {
  snapshotId: string;
  generation: number;
  itemsTotal: number;
  dailyClaimed: boolean;
  projectCount: number;
  deletedProjectCount: number;
}

async function insertItem(db: Db, runId: string, snapshotId: string, kind: string, key: string, projectId: string | null,
                          generation: number, sha: string | null, dataSha: string | null) {
  await db.query(
    `INSERT INTO "BackupRunItem" ("id", "runId", "snapshotId", "itemKind", "artifactKey", "projectId", "generation", "artifactSha256",
            "dataSha256", "status", "createdAt", "updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'PENDING',$10,$10)
     ON CONFLICT ("runId", "itemKind", "artifactKey") DO NOTHING`,
    [crypto.randomUUID(), runId, snapshotId, kind, key, projectId, generation, sha, dataSha, ts()]
  );
}

async function captureOnce(opts: CaptureOptions): Promise<CaptureResult> {
  return withTx(async (db) => {
    // FIRST statement: fixes the REPEATABLE READ snapshot and row-locks the counter. A capture that committed after
    // this snapshot was taken makes this UPDATE fail with 40001, so generation order always equals snapshot order.
    const gen = await db.query<{ g: string; incarnationId: string; incarnationSeq: number; instanceId: string }>(
      `UPDATE "BackupState" SET "lastGeneration" = GREATEST("lastGeneration", "generationFloor") + 1
        WHERE "id" = 'PRIMARY'
        RETURNING "lastGeneration" AS g, "incarnationId", "incarnationSeq", "instanceId"`
    );
    if (!gen.rows[0]?.incarnationId) throw new Error('JB_BACKUP_INCARNATION_MISSING: BackupState row is missing.');
    const generation = toNum(gen.rows[0].g);
    const { incarnationId, incarnationSeq, instanceId } = gen.rows[0];

    const snapInfo = await db.query<{ xmax: string; snap: string; now: Date }>(
      `SELECT pg_snapshot_xmax(pg_current_snapshot())::text AS xmax, pg_current_snapshot()::text AS snap,
              (now() AT TIME ZONE 'UTC') AS now`
    );
    const identity = await probeIdentity(db, instanceId);
    const snapshotId = crypto.randomUUID();
    const capturedAt = new Date(snapInfo.rows[0].now).toISOString();
    const meta: SnapshotMeta = {
      snapshotId, generation, incarnationId, incarnationSeq, capturedAt,
      captureXmax: snapInfo.rows[0].xmax, identityHash: identity.hash || 'unverifiable',
    };

    const snap = await loadSnapshotData(db);
    const idx = new SnapshotIndex(snap);
    const states = (await db.query<Row>(`SELECT * FROM "ProjectBackupState"`)).rows;
    const stateById = new Map(states.map((s) => [String(s.projectId), s]));
    const liveIds = new Set(snap.projects.map((p) => String(p.id)));

    await db.query(
      `INSERT INTO "BackupSnapshot" ("id", "generation", "incarnationId", "runId", "capturedAt", "captureXmax", "snapshotText",
              "identityHash", "status", "createdAt")
       VALUES ($1,$2,$3,$4,$5,$6::bigint,$7,$8,'STAGED',$9)`,
      [snapshotId, generation, incarnationId, opts.runId, capturedAt, snapInfo.rows[0].xmax, snapInfo.rows[0].snap, meta.identityHash, ts()]
    );

    let items = 0;
    let totalBytes = 0;

    // Project-wise artifacts
    for (const project of snap.projects) {
      const a = buildProjectArtifact(meta, idx, project);
      await stageArtifact(db, snapshotId, generation, a);
      totalBytes += a.bytes;
      const pid = String(project.id);
      await db.query(
        `INSERT INTO "ProjectBackupState" ("projectId", "projectCode", "projectName", "latestStagedGeneration", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,$5)
         ON CONFLICT ("projectId") DO UPDATE SET "projectCode" = EXCLUDED."projectCode", "projectName" = EXCLUDED."projectName",
                "latestStagedGeneration" = GREATEST("ProjectBackupState"."latestStagedGeneration", EXCLUDED."latestStagedGeneration")`,
        [pid, project.projectCode, project.projectName, generation, ts()]
      );
      await insertItem(db, opts.runId, snapshotId, 'PROJECT_DATA', pid, pid, generation, a.sha256, a.dataSha256);
      items++;
    }

    // Deleted projects: previously backed-up projects that no longer exist, plus projects that were created and
    // deleted between runs (known only from their PROJECT tombstone).
    const deletedCandidates = new Map<string, { code: string; name: string }>();
    for (const s of states) {
      if (!liveIds.has(String(s.projectId)) && s.lifecycle !== 'DELETED_RECORDED') {
        deletedCandidates.set(String(s.projectId), { code: s.projectCode, name: s.projectName });
      }
    }
    for (const t of snap.tombstones) {
      if (t.tableName === 'Project' && t.eventKind === 'ROW_DELETED' && !liveIds.has(String(t.rowId)) && !stateById.has(String(t.rowId))) {
        const rd = (t.rowData || {}) as Row;
        deletedCandidates.set(String(t.rowId), { code: String(rd.projectCode || 'UNKNOWN'), name: String(rd.projectName || 'Unknown project') });
      }
    }
    let deletedCount = 0;
    for (const [pid, info] of deletedCandidates) {
      const state = stateById.get(pid);
      const detectedAt = state?.deletedDetectedAt ? new Date(state.deletedDetectedAt).toISOString() : capturedAt;
      if (!state) {
        await db.query(
          `INSERT INTO "ProjectBackupState" ("projectId", "projectCode", "projectName", "lifecycle", "deletedDetectedAt", "createdAt", "updatedAt")
           VALUES ($1,$2,$3,'DELETED_PENDING_RECORD',$4,$5,$5) ON CONFLICT ("projectId") DO NOTHING`,
          [pid, info.code, info.name, detectedAt, ts()]
        );
      } else if (state.lifecycle === 'ACTIVE') {
        await db.query(
          `UPDATE "ProjectBackupState" SET "lifecycle" = 'DELETED_PENDING_RECORD', "deletedDetectedAt" = $2 WHERE "projectId" = $1`,
          [pid, detectedAt]
        );
      }

      let lastBackup: LastBackupInput = { available: false, generation: 0, sha256: null, content: null, unavailableReason: 'never backed up' };
      if (state && state.acceptedSnapshotId && toNum(state.acceptedGeneration) > 0) {
        const staged = await loadStagedArtifact(db, state.acceptedSnapshotId, 'PROJECT_DATA', pid);
        if (staged && staged.sha256 === state.acceptedSha256) {
          lastBackup = { available: true, generation: toNum(state.acceptedGeneration), sha256: staged.sha256, content: staged.content };
        } else {
          lastBackup = { available: false, generation: toNum(state.acceptedGeneration), sha256: state.acceptedSha256,
            content: null, unavailableReason: 'the retained copy is missing or failed its integrity check; the Drive copy is preserved unchanged' };
        }
      }
      const a = buildDeletedProjectArtifact(meta, idx, { projectId: pid, projectCode: info.code, projectName: info.name, detectedAt, lastBackup });
      await stageArtifact(db, snapshotId, generation, a);
      totalBytes += a.bytes;
      await insertItem(db, opts.runId, snapshotId, 'DELETED_PROJECT', pid, pid, generation, a.sha256, a.dataSha256);
      items++;
      deletedCount++;
    }

    // Daily complete backup for this run's date (claimed once, bound to this snapshot forever).
    let dailyClaimed = false;
    if (opts.backupDate) {
      const projectIndex = (await db.query<Row>(
        `SELECT "projectId", "projectCode", "projectName", "lifecycle", "acceptedGeneration"::text AS "acceptedGeneration"
           FROM "ProjectBackupState" ORDER BY "projectId"`
      )).rows;
      const a = buildDailyArtifact(meta, snap, opts.backupDate, projectIndex);
      const claim = await db.query(
        `INSERT INTO "DailyBackup" ("backupDate", "runId", "snapshotId", "generation", "status", "artifactSha256", "artifactMd5",
                "sizeBytes", "capturedAt", "createdAt", "updatedAt")
         VALUES ($1::date,$2,$3,$4,'CAPTURED',$5,$6,$7,$8,$9,$9) ON CONFLICT ("backupDate") DO NOTHING`,
        [opts.backupDate, opts.runId, snapshotId, generation, a.sha256, a.md5, a.bytes, capturedAt, ts()]
      );
      if (claim.rowCount === 1) {
        await stageArtifact(db, snapshotId, generation, a);
        totalBytes += a.bytes;
        await insertItem(db, opts.runId, snapshotId, 'DAILY', a.key, null, generation, a.sha256, a.dataSha256);
        items++;
        dailyClaimed = true;
      }
    }

    // Late completion: unfinished dailies from earlier dates are carried forward with their ORIGINAL snapshot.
    const carry = await db.query<Row>(
      `SELECT d."backupDate"::text AS "backupDate", d."snapshotId", d."generation"::text AS generation, d."artifactSha256"
         FROM "DailyBackup" d
        WHERE d."status" IN ('CAPTURED', 'FAILED') AND d."runId" IS DISTINCT FROM $1
          AND NOT EXISTS (SELECT 1 FROM "BackupRun" r WHERE r."id" = d."runId" AND r."status" IN ('CAPTURING', 'RUNNING', 'FINALIZING'))`,
      [opts.runId]
    );
    for (const d of carry.rows) {
      await insertItem(db, opts.runId, d.snapshotId, 'DAILY', `daily:${d.backupDate}`, null, toNum(d.generation), d.artifactSha256, null);
      items++;
    }

    await db.query(
      `UPDATE "BackupSnapshot" SET "projectCount" = $2, "deletedProjectCount" = $3, "totalBytes" = $4 WHERE "id" = $1`,
      [snapshotId, snap.projects.length, deletedCount, totalBytes]
    );
    await db.query(
      `UPDATE "BackupState" SET "lastCaptureXmax" = GREATEST("lastCaptureXmax", $1::bigint) WHERE "id" = 'PRIMARY'`,
      [snapInfo.rows[0].xmax]
    );
    const upd = await db.query(
      `UPDATE "BackupRun" SET "status" = 'RUNNING', "phase" = 'UPLOADING', "snapshotId" = $2, "generation" = $3, "incarnationId" = $4,
              "capturedAt" = $5, "itemsTotal" = $6, "updatedAt" = $7
        WHERE "id" = $1 AND "status" = 'CAPTURING'`,
      [opts.runId, snapshotId, generation, incarnationId, capturedAt, items, ts()]
    );
    if (upd.rowCount !== 1) throw new Error('Run is no longer in CAPTURING state; capture discarded.');

    return { snapshotId, generation, itemsTotal: items, dailyClaimed, projectCount: snap.projects.length, deletedProjectCount: deletedCount };
  }, 'REPEATABLE READ');
}

export async function captureSnapshot(opts: CaptureOptions): Promise<CaptureResult> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await captureOnce(opts);
    } catch (err) {
      if (!isSerializationFailure(err)) throw err;
      lastErr = err;
      await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    }
  }
  throw lastErr;
}

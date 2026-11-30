import { GoogleDriveAuthService } from '../services/googleDriveAuth.service';
import { Row } from './artifacts';
import { backupConfig, backupEnvironment, SCHEDULE_CRON_UTC } from './config';
import { toNum, withDb } from './db';
import { checkTombstoneProtection, preflight } from './engine';
import { checkIdentity, loadState, probeIdentity } from './identity';
import { addDays, istDate, istMinutes, nextScheduledRun, SCHEDULED_MINUTE_IST } from './time';

export type Health = 'OK' | 'WARNING' | 'CRITICAL' | 'DISABLED' | 'UNKNOWN';
const rank: Record<Health, number> = { OK: 0, DISABLED: 1, UNKNOWN: 2, WARNING: 3, CRITICAL: 4 };
const worst = (...h: Health[]): Health => h.reduce((a, b) => (rank[b] > rank[a] ? b : a), 'OK' as Health);

function iso(v: unknown): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function runView(r: Row | undefined | null) {
  if (!r) return null;
  return {
    id: r.id, runType: r.runType, triggeredBy: r.triggeredBy, backupDate: r.backupDate ?? null, status: r.status, phase: r.phase,
    generation: r.generation ? toNum(r.generation) : null, itemsTotal: r.itemsTotal, itemsDone: r.itemsDone, itemsFailed: r.itemsFailed,
    errorCode: r.errorCode, errorMessage: r.errorMessage, startedAt: iso(r.startedAt), capturedAt: iso(r.capturedAt), finishedAt: iso(r.finishedAt),
    leaseActive: Boolean(r.leaseExpiresAt && new Date(r.leaseExpiresAt).getTime() > Date.now()),
  };
}

/**
 * Admin dashboard data. Each component is assessed independently and the overall status is the worst of them,
 * so a successful daily backup can never hide stale or failed project-wise backups.
 * Contains no business data: project codes/names and statuses only.
 */
export async function getDashboard(opts: { includeDriveChecks?: boolean } = {}) {
  const drive = await GoogleDriveAuthService.getStatus();
  const now = new Date();
  const today = istDate(now);

  return withDb(async (db) => {
    let state: Awaited<ReturnType<typeof loadState>> | null = null;
    let incarnationError: string | null = null;
    try {
      state = await loadState(db);
    } catch (err) {
      incarnationError = (err as Error).message;
    }
    const tomb = await checkTombstoneProtection(db).catch(() => ({ ok: false, expected: 0, present: 0, missing: ['(backup tables not installed)'] }));
    const tombCount = state ? toNum((await db.query<Row>(`SELECT count(*)::bigint AS n FROM "BackupTombstone"`)).rows[0].n) : 0;
    const identity = state ? await probeIdentity(db, state.instanceId) : null;
    const idCheck = identity && state ? checkIdentity(identity, state.boundIdentityHash, Boolean(state.enabled)) : null;

    const runs = state ? (await db.query<Row>(`SELECT *, "backupDate"::text AS "backupDate" FROM "BackupRun" ORDER BY "createdAt" DESC LIMIT 1`)).rows : [];
    const activeRun = state?.activeRunId
      ? (await db.query<Row>(`SELECT *, "backupDate"::text AS "backupDate" FROM "BackupRun" WHERE "id" = $1`, [state.activeRunId])).rows[0]
      : null;
    const lastCompleted = state ? (await db.query<Row>(`SELECT *, "backupDate"::text AS "backupDate" FROM "BackupRun" WHERE "status" = 'COMPLETED' ORDER BY "finishedAt" DESC LIMIT 1`)).rows[0] : null;

    // Daily
    const dailies = state ? (await db.query<Row>(`SELECT "backupDate"::text AS d, "status", "verifiedAt", "lastError", "lastErrorCode", "attempts" FROM "DailyBackup"
                                                  WHERE "backupDate" >= $1::date ORDER BY "backupDate" DESC`, [addDays(today, -backupConfig.missedDatesLookbackDays)])).rows : [];
    const byDate = new Map(dailies.map((d) => [d.d, d]));
    const lastVerified = dailies.find((d) => d.status === 'VERIFIED') || null;
    const missedDates: Array<{ date: string; status: string; reason: string | null }> = [];
    if (state?.enabledAt) {
      const start = istDate(new Date(state.enabledAt));
      const firstDue = istMinutes(new Date(state.enabledAt)) <= SCHEDULED_MINUTE_IST ? start : addDays(start, 1);
      const graceToday = istMinutes(now) >= SCHEDULED_MINUTE_IST + 120;
      for (let d = firstDue; d <= today; d = addDays(d, 1)) {
        if (d === today && !graceToday) break;
        const row = byDate.get(d);
        if (!row || row.status !== 'VERIFIED') missedDates.push({ date: d, status: row?.status || 'NOT_CAPTURED', reason: row?.lastError || null });
      }
    }
    const todayRow = byDate.get(today) || null;
    const dailyInProgress = missedDates.filter((m) => ['CAPTURED', 'UPLOADING'].includes(m.status) && activeRun);
    const dailyHealth: Health = !state?.enabled ? 'DISABLED'
      : missedDates.length === 0 ? 'OK'
      : missedDates.length === dailyInProgress.length ? 'WARNING' : 'CRITICAL';

    // Projects
    const projects = state ? (await db.query<Row>(`SELECT * FROM "ProjectBackupState" ORDER BY "projectCode"`)).rows : [];
    const live = state ? new Set((await db.query<Row>(`SELECT "id" FROM "Project"`)).rows.map((r) => String(r.id))) : new Set<string>();
    const lastGoodGen = lastCompleted?.generation ? toNum(lastCompleted.generation) : 0;
    const staleCutoff = Date.now() - 26 * 3600_000;
    const projectRows = projects.filter((p) => p.lifecycle === 'ACTIVE').map((p) => {
      const confirmed = toNum(p.confirmedGeneration);
      const latest = toNum(p.latestStagedGeneration);
      const confirmedAt = p.confirmedAt ? new Date(p.confirmedAt).getTime() : 0;
      let status: string;
      if (p.lastErrorCode && confirmed < latest) status = 'FAILED';
      else if (confirmed === 0) status = 'NEVER_BACKED_UP';
      else if (confirmed < latest || confirmedAt < staleCutoff) status = 'STALE';
      else status = 'CURRENT';
      return {
        projectId: p.projectId, projectCode: p.projectCode, projectName: p.projectName, status,
        acceptedGeneration: toNum(p.acceptedGeneration), confirmedGeneration: confirmed, latestStagedGeneration: latest,
        acceptedAt: iso(p.acceptedAt), confirmedAt: iso(p.confirmedAt), lastErrorCode: p.lastErrorCode, lastError: p.lastError,
      };
    });
    const notYetCaptured = [...live].filter((id) => !projects.some((p) => p.projectId === id)).length;
    const projectProblems = projectRows.filter((p) => p.status !== 'CURRENT');
    const projectHealth: Health = !state?.enabled ? 'DISABLED'
      : projectRows.some((p) => p.status === 'FAILED') ? 'CRITICAL'
      : projectProblems.length || notYetCaptured ? 'WARNING' : 'OK';

    const deleted = projects.filter((p) => p.lifecycle !== 'ACTIVE').map((p) => ({
      projectId: p.projectId, projectCode: p.projectCode, projectName: p.projectName, lifecycle: p.lifecycle,
      deletedDetectedAt: iso(p.deletedDetectedAt), recordVerifiedAt: iso(p.deletedRecordVerifiedAt), lastError: p.lastError,
    }));
    const deletedHealth: Health = !state?.enabled ? 'DISABLED' : deleted.some((d) => d.lifecycle === 'DELETED_PENDING_RECORD') ? 'WARNING' : 'OK';

    // Items needing attention (latest run with a snapshot)
    const focusRunId = activeRun?.id || runs[0]?.id || null;
    const items = focusRunId ? (await db.query<Row>(
      `SELECT i."id", i."itemKind", i."artifactKey", i."projectId", i."generation"::text AS generation, i."status", i."attempts", i."lastErrorCode", i."lastError",
              s."projectCode", s."projectName"
         FROM "BackupRunItem" i LEFT JOIN "ProjectBackupState" s ON s."projectId" = i."projectId"
        WHERE i."runId" = $1 AND i."status" NOT IN ('VERIFIED', 'UNCHANGED', 'SUPERSEDED')
        ORDER BY i."itemKind", i."artifactKey" LIMIT 200`, [focusRunId])).rows : [];
    const pendingItems = items.filter((i) => ['PENDING', 'AMBIGUOUS', 'IN_PROGRESS'].includes(i.status));
    const failedItems = items.filter((i) => ['FAILED', 'BLOCKED', 'ABANDONED'].includes(i.status));

    const anomalies = state ? (await db.query<Row>(
      `SELECT "id", "kind", "severity", "status", "projectId", "backupDate"::text AS "backupDate", "driveFileId", "message", "createdAt"
         FROM "BackupAnomaly" WHERE "status" = 'OPEN' ORDER BY "createdAt" DESC LIMIT 100`)).rows : [];

    // Quota (cached from the last preflight; refreshed on demand)
    let quota: Row | null = state?.lastQuotaCheckedAt ? { freeBytes: state.lastQuotaBytesFree === null ? null : toNum(state.lastQuotaBytesFree), checkedAt: iso(state.lastQuotaCheckedAt) } : null;
    let preflightResult: Row | null = null;
    if (opts.includeDriveChecks && state && drive.connected) {
      const pf = await preflight({ requireEnabled: Boolean(state.enabled), checkDrive: true });
      preflightResult = { ok: pf.ok, code: pf.code, message: pf.message };
      if (pf.quota) quota = { limitBytes: pf.quota.limit, usageBytes: pf.quota.usage, freeBytes: pf.quota.free, checkedAt: new Date().toISOString() };
    }
    const quotaHealth: Health = !quota || quota.freeBytes === null || quota.freeBytes === undefined ? 'UNKNOWN'
      : quota.freeBytes < backupConfig.quotaMinFreeBytes ? 'CRITICAL'
      : quota.limitBytes && quota.usageBytes / quota.limitBytes > backupConfig.quotaWarnRatio ? 'WARNING'
      : quota.freeBytes < backupConfig.quotaMinFreeBytes * 3 ? 'WARNING' : 'OK';

    const driveHealth: Health = drive.reauthRequired ? 'CRITICAL' : !drive.connected ? (state?.enabled ? 'CRITICAL' : 'DISABLED')
      : drive.folderAccessStatus !== 'VERIFIED' ? 'CRITICAL' : 'OK';
    const tombHealth: Health = tomb.ok && !incarnationError ? 'OK' : 'CRITICAL';
    const configHealth: Health = !state ? 'CRITICAL' : state.regressionDetected ? 'CRITICAL'
      : !state.enabled ? 'DISABLED' : idCheck && !idCheck.ok ? 'CRITICAL'
      : preflightResult && !preflightResult.ok && preflightResult.code !== 'DRIVE_QUOTA_LOW' ? 'CRITICAL' : 'OK';
    const anomalyHealth: Health = anomalies.some((a) => a.severity === 'CRITICAL') ? 'CRITICAL'
      : anomalies.some((a) => a.severity === 'ERROR') ? 'CRITICAL' : anomalies.length ? 'WARNING' : 'OK';

    const overall = !state?.enabled
      ? worst('DISABLED', tombHealth)
      : worst(driveHealth, tombHealth, configHealth, dailyHealth, projectHealth, deletedHealth, anomalyHealth, quotaHealth === 'UNKNOWN' ? 'OK' : quotaHealth);

    return {
      generatedAt: now.toISOString(),
      overall,
      components: { drive: driveHealth, configuration: configHealth, tombstones: tombHealth, daily: dailyHealth, projects: projectHealth, deletedProjects: deletedHealth, quota: quotaHealth, anomalies: anomalyHealth },
      drive: {
        connected: drive.connected, status: drive.status, reauthRequired: drive.reauthRequired, googleEmail: drive.googleEmail,
        rootFolderName: drive.rootFolderName, folderAccessStatus: drive.folderAccessStatus, lastTokenError: drive.lastTokenError,
      },
      configuration: {
        enabled: Boolean(state?.enabled), enabledAt: iso(state?.enabledAt), environment: backupEnvironment(),
        identity: identity ? { kind: identity.kind, hash: identity.hash, bound: Boolean(state?.boundIdentityHash), matches: idCheck?.ok ?? false, code: idCheck?.code ?? null, message: idCheck?.message ?? null } : null,
        incarnation: state ? { id: state.incarnationId, seq: state.incarnationSeq, lastGeneration: toNum(state.lastGeneration) } : null,
        incarnationError,
        regressionDetected: Boolean(state?.regressionDetected), regressionDetail: state?.regressionDetail ?? null,
        preflight: preflightResult,
      },
      tombstones: { ...tomb, recordedEvents: tombCount },
      schedule: { cronUtc: SCHEDULE_CRON_UTC, description: 'Daily at 02:00 Asia/Kolkata (GitHub Actions)', nextRunAt: nextScheduledRun(now).toISOString() },
      daily: {
        lastVerifiedDate: lastVerified?.d ?? null, lastVerifiedAt: iso(lastVerified?.verifiedAt), today: { date: today, status: todayRow?.status ?? 'NOT_CAPTURED', lastError: todayRow?.lastError ?? null },
        missedDates,
      },
      projects: { total: projectRows.length, current: projectRows.filter((p) => p.status === 'CURRENT').length, notYetCaptured, problems: projectProblems, all: projectRows },
      deletedProjects: { pending: deleted.filter((d) => d.lifecycle === 'DELETED_PENDING_RECORD'), recorded: deleted.filter((d) => d.lifecycle === 'DELETED_RECORDED').length, all: deleted },
      activeRun: runView(activeRun),
      lastRun: runView(runs[0]),
      lastSuccessfulRun: runView(lastCompleted),
      pendingItems, failedItems,
      anomalies,
    };
  });
}

export async function listRuns(limit = 30) {
  return withDb(async (db) => (await db.query<Row>(`SELECT *, "backupDate"::text AS "backupDate" FROM "BackupRun" ORDER BY "createdAt" DESC LIMIT $1`, [Math.min(200, Math.max(1, limit))])).rows.map(runView));
}

export async function getRunDetail(runId: string) {
  return withDb(async (db) => {
    const run = (await db.query<Row>(`SELECT *, "backupDate"::text AS "backupDate" FROM "BackupRun" WHERE "id" = $1`, [runId])).rows[0];
    if (!run) return null;
    const items = (await db.query<Row>(
      `SELECT i."id", i."itemKind", i."artifactKey", i."projectId", i."generation"::text AS generation, i."status", i."attempts", i."lastErrorCode", i."lastError",
              i."driveFileId", i."startedAt", i."finishedAt", s."projectCode", s."projectName"
         FROM "BackupRunItem" i LEFT JOIN "ProjectBackupState" s ON s."projectId" = i."projectId" WHERE i."runId" = $1 ORDER BY i."itemKind", i."artifactKey"`, [runId])).rows;
    const anomalies = (await db.query<Row>(`SELECT "id", "kind", "severity", "status", "message", "createdAt" FROM "BackupAnomaly" WHERE "runId" = $1 ORDER BY "createdAt"`, [runId])).rows;
    return { run: runView(run), items: items.map((i) => ({ ...i, generation: toNum(i.generation) }) as Row), anomalies };
  });
}

export async function listFiles(filter: { projectId?: string; limit?: number }) {
  return withDb(async (db) => (await db.query<Row>(
    `SELECT "id", "artifactKind", "projectId", "backupDate"::text AS "backupDate", "driveFileId", "fileName", "generation"::text AS generation,
            "artifactSha256", "sizeBytes", "verifiedAt", "runId"
       FROM "BackupFileRecord" WHERE ($1::text IS NULL OR "projectId" = $1) ORDER BY "verifiedAt" DESC LIMIT $2`,
    [filter.projectId ?? null, Math.min(500, filter.limit ?? 100)]
  )).rows.map((r) => ({ ...r, generation: toNum(r.generation) })));
}

export async function listAnomalies(status: 'OPEN' | 'ALL' = 'OPEN') {
  return withDb(async (db) => (await db.query<Row>(
    `SELECT "id", "kind", "severity", "status", "projectId", "backupDate"::text AS "backupDate", "driveFileId", "runId", "message", "details",
            "decision", "decisionNote", "resolvedAt", "createdAt"
       FROM "BackupAnomaly" WHERE ($1 = 'ALL' OR "status" = 'OPEN') ORDER BY "createdAt" DESC LIMIT 300`, [status])).rows);
}

import { sha256Hex } from './canonical';
import { backupEnvironment, expectedIdentityFromEnv } from './config';
import { Db } from './db';

export type IdentityKind = 'neon' | 'pg' | 'unverifiable';

export interface DbIdentity {
  kind: IdentityKind;
  /** Human-readable identity, e.g. neon:<tenant>:<timeline>:<db>. Contains no credentials. */
  label: string | null;
  /** First 32 hex chars of sha256(label); stamped on Drive folders and in every manifest. */
  hash: string | null;
  database: string;
  neonTenantId: string | null;
  neonTimelineId: string | null;
  reason: string | null;
}

export function identityHash(label: string): string {
  return sha256Hex(`jb-erp-db-identity|${label}`).slice(0, 32);
}

/**
 * Reads the identity of the database the server is actually connected to. Neon exposes the tenant and timeline of
 * the compute as settings; a branch (even one created from production) has a different timeline.
 * UNVERIFIED for production until `SELECT name FROM pg_settings WHERE name LIKE 'neon.%'` is run there.
 */
export async function probeIdentity(db: Db, instanceId: string): Promise<DbIdentity> {
  const { rows } = await db.query<{ db: string; tenant: string | null; timeline: string | null }>(
    `SELECT current_database() AS db,
            nullif(current_setting('neon.tenant_id', true), '') AS tenant,
            nullif(current_setting('neon.timeline_id', true), '') AS timeline`
  );
  const r = rows[0];
  const env = backupEnvironment();

  if (r.tenant && r.timeline) {
    const label = `neon:${r.tenant}:${r.timeline}:${r.db}`;
    return { kind: 'neon', label, hash: identityHash(label), database: r.db, neonTenantId: r.tenant, neonTimelineId: r.timeline, reason: null };
  }

  if (env === 'sandbox') {
    let sysId = 'unknown';
    try {
      const s = await db.query<{ id: string }>(`SELECT system_identifier::text AS id FROM pg_control_system()`);
      sysId = s.rows[0]?.id || 'unknown';
    } catch {
      // Not readable for non-superusers; the instance id still distinguishes databases.
    }
    const label = `pg:${sysId}:${r.db}:${instanceId}`;
    return { kind: 'pg', label, hash: identityHash(label), database: r.db, neonTenantId: null, neonTimelineId: null, reason: null };
  }

  return {
    kind: 'unverifiable',
    label: null,
    hash: null,
    database: r.db,
    neonTenantId: null,
    neonTimelineId: null,
    reason: 'Neon tenant/timeline settings are not readable on this connection, so the database cannot be identified. Production Drive writes stay disabled.',
  };
}

export interface IdentityCheck {
  ok: boolean;
  code: string | null;
  message: string | null;
  identity: DbIdentity;
}

/** Fail-closed comparison of live identity with configuration and the bound identity stored in BackupState. */
export function checkIdentity(identity: DbIdentity, boundHash: string | null, requireBound: boolean): IdentityCheck {
  const env = backupEnvironment();
  const fail = (code: string, message: string): IdentityCheck => ({ ok: false, code, message, identity });

  if (env === 'unset') {
    return fail('BACKUP_ENVIRONMENT_UNSET', 'BACKUP_ENVIRONMENT must be "production" (or "sandbox" outside production).');
  }
  if (!identity.hash || !identity.label) {
    return fail('IDENTITY_UNVERIFIABLE', identity.reason || 'Database identity cannot be determined.');
  }
  if (env === 'production') {
    if (identity.kind !== 'neon') return fail('IDENTITY_UNVERIFIABLE', 'Production requires a Neon-verified database identity.');
    const expected = expectedIdentityFromEnv();
    if (!expected) return fail('IDENTITY_NOT_CONFIGURED', 'BACKUP_EXPECTED_DB_IDENTITY is not set.');
    if (expected !== identity.label && expected !== identity.hash) {
      return fail('IDENTITY_MISMATCH', 'The connected database does not match BACKUP_EXPECTED_DB_IDENTITY (wrong branch or database).');
    }
  }
  if (boundHash && boundHash !== identity.hash) {
    return fail('IDENTITY_MISMATCH', 'The connected database differs from the identity bound to the backup system. A controlled incarnation rotation is required.');
  }
  if (requireBound && !boundHash) {
    return fail('IDENTITY_NOT_BOUND', 'Backups have not been enabled for this database yet.');
  }
  return { ok: true, code: null, message: null, identity };
}

export interface BackupStateRow {
  id: string;
  incarnationId: string;
  incarnationSeq: number;
  instanceId: string;
  lastGeneration: string;
  generationFloor: string;
  lastCaptureXmax: string;
  activeRunId: string | null;
  enabled: boolean;
  enabledAt: Date | null;
  environment: string | null;
  boundIdentityHash: string | null;
  boundIdentityLabel: string | null;
  regressionDetected: boolean;
  regressionDetail: string | null;
  lastQuotaBytesFree: string | null;
  lastQuotaCheckedAt: Date | null;
}

export class BackupStateMissingError extends Error {
  constructor() {
    super('Backup state / incarnation is missing. Apply prisma/manual-migrations/2026-11-30_backup_foundation.sql.');
    this.name = 'BackupStateMissingError';
  }
}

export async function loadState(db: Db, forUpdate = false): Promise<BackupStateRow> {
  const { rows } = await db.query<BackupStateRow>(
    `SELECT s.* FROM "BackupState" s
       JOIN "BackupIncarnation" i ON i."id" = s."incarnationId" AND i."seq" = s."incarnationSeq"
      WHERE s."id" = 'PRIMARY'${forUpdate ? ' FOR UPDATE OF s' : ''}`
  );
  if (!rows[0] || !rows[0].incarnationId) throw new BackupStateMissingError();
  return rows[0];
}

/** Snapshot xmax as a 64-bit transaction id (xid8, epoch-extended). Does not consume a transaction id. */
export async function currentXmax(db: Db): Promise<string> {
  const { rows } = await db.query<{ x: string }>(`SELECT pg_snapshot_xmax(pg_current_snapshot())::text AS x`);
  return rows[0].x;
}

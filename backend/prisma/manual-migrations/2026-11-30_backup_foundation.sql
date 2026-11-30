-- =====================================================================================================
-- Google Drive backup foundation (Stage 1 of the backup system; see docs/backup/DESIGN.md)
--
-- ADDITIVE AND IDEMPOTENT. Creates new tables, functions and triggers only. It never drops, renames or
-- rewrites an existing business table or row. Safe to run more than once.
--
-- Requires PostgreSQL 13+ (pg_current_xact_id / xid8, built-in sha256, gen_random_uuid).
--
-- Effects on existing behaviour (intentional):
--   * Every DELETE on a protected business table writes a tombstone row in the same transaction. If the
--     tombstone cannot be written (e.g. backup incarnation missing) the DELETE fails and rolls back.
--   * TRUNCATE on protected business tables and backup tables is rejected.
-- =====================================================================================================
BEGIN;

-- ---------------------------------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "BackupIncarnation" (
  "id"              TEXT         NOT NULL,
  "seq"             INTEGER      NOT NULL,
  "predecessorId"   TEXT,
  "reason"          TEXT         NOT NULL,
  "identityHash"    TEXT,
  "generationFloor" BIGINT       NOT NULL DEFAULT 0,
  "createdByUserId" TEXT,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupIncarnation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BackupIncarnation_seq_key" ON "BackupIncarnation"("seq");

CREATE TABLE IF NOT EXISTS "BackupState" (
  "id"                 TEXT         NOT NULL DEFAULT 'PRIMARY',
  "incarnationId"      TEXT         NOT NULL,
  "incarnationSeq"     INTEGER      NOT NULL,
  "instanceId"         TEXT         NOT NULL,
  "lastGeneration"     BIGINT       NOT NULL DEFAULT 0,
  "generationFloor"    BIGINT       NOT NULL DEFAULT 0,
  "lastCaptureXmax"    BIGINT       NOT NULL DEFAULT 0,
  "activeRunId"        TEXT,
  "enabled"            BOOLEAN      NOT NULL DEFAULT false,
  "enabledAt"          TIMESTAMP(3),
  "environment"        TEXT,
  "boundIdentityHash"  TEXT,
  "boundIdentityLabel" TEXT,
  "boundAt"            TIMESTAMP(3),
  "boundByUserId"      TEXT,
  "regressionDetected" BOOLEAN      NOT NULL DEFAULT false,
  "regressionDetail"   TEXT,
  "lastQuotaBytesFree" BIGINT,
  "lastQuotaCheckedAt" TIMESTAMP(3),
  "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "BackupRun" (
  "id"                TEXT         NOT NULL,
  "runType"           TEXT         NOT NULL,
  "triggeredBy"       TEXT         NOT NULL,
  "triggeredByUserId" TEXT,
  "backupDate"        DATE,
  "status"            TEXT         NOT NULL DEFAULT 'CAPTURING',
  "phase"             TEXT,
  "snapshotId"        TEXT,
  "generation"        BIGINT,
  "incarnationId"     TEXT,
  "leaseOwner"        TEXT,
  "leaseToken"        BIGINT       NOT NULL DEFAULT 0,
  "leaseExpiresAt"    TIMESTAMP(3),
  "itemsTotal"        INTEGER      NOT NULL DEFAULT 0,
  "itemsDone"         INTEGER      NOT NULL DEFAULT 0,
  "itemsFailed"       INTEGER      NOT NULL DEFAULT 0,
  "errorCode"         TEXT,
  "errorMessage"      TEXT,
  "startedAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "capturedAt"        TIMESTAMP(3),
  "finishedAt"        TIMESTAMP(3),
  "lastHeartbeatAt"   TIMESTAMP(3),
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BackupRun_status_idx" ON "BackupRun"("status");
CREATE INDEX IF NOT EXISTS "BackupRun_backupDate_idx" ON "BackupRun"("backupDate");
CREATE INDEX IF NOT EXISTS "BackupRun_createdAt_idx" ON "BackupRun"("createdAt");

CREATE TABLE IF NOT EXISTS "BackupSnapshot" (
  "id"                  TEXT         NOT NULL,
  "generation"          BIGINT       NOT NULL,
  "incarnationId"       TEXT         NOT NULL,
  "runId"               TEXT,
  "capturedAt"          TIMESTAMP(3) NOT NULL,
  "captureXmax"         BIGINT       NOT NULL,
  "snapshotText"        TEXT,
  "identityHash"        TEXT,
  "projectCount"        INTEGER      NOT NULL DEFAULT 0,
  "deletedProjectCount" INTEGER      NOT NULL DEFAULT 0,
  "totalBytes"          BIGINT       NOT NULL DEFAULT 0,
  "status"              TEXT         NOT NULL DEFAULT 'STAGED',
  "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BackupSnapshot_generation_key" ON "BackupSnapshot"("generation");
CREATE INDEX IF NOT EXISTS "BackupSnapshot_capturedAt_idx" ON "BackupSnapshot"("capturedAt");

CREATE TABLE IF NOT EXISTS "BackupSnapshotChunk" (
  "id"             TEXT         NOT NULL,
  "snapshotId"     TEXT         NOT NULL,
  "generation"     BIGINT       NOT NULL,
  "artifactKind"   TEXT         NOT NULL,
  "artifactKey"    TEXT         NOT NULL,
  "projectId"      TEXT,
  "chunkIndex"     INTEGER      NOT NULL,
  "chunkCount"     INTEGER      NOT NULL,
  "content"        TEXT         NOT NULL,
  "chunkSha256"    TEXT         NOT NULL,
  "artifactSha256" TEXT         NOT NULL,
  "artifactMd5"    TEXT         NOT NULL,
  "artifactBytes"  INTEGER      NOT NULL,
  "dataSha256"     TEXT         NOT NULL,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupSnapshotChunk_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BackupSnapshotChunk_snapshotId_artifactKind_artifactKey_chu_key"
  ON "BackupSnapshotChunk"("snapshotId", "artifactKind", "artifactKey", "chunkIndex");
CREATE INDEX IF NOT EXISTS "BackupSnapshotChunk_projectId_generation_idx" ON "BackupSnapshotChunk"("projectId", "generation");

CREATE TABLE IF NOT EXISTS "BackupRunItem" (
  "id"             TEXT         NOT NULL,
  "runId"          TEXT         NOT NULL,
  "snapshotId"     TEXT         NOT NULL,
  "itemKind"       TEXT         NOT NULL,
  "artifactKey"    TEXT         NOT NULL,
  "projectId"      TEXT,
  "generation"     BIGINT       NOT NULL,
  "artifactSha256" TEXT,
  "dataSha256"     TEXT,
  "status"         TEXT         NOT NULL DEFAULT 'PENDING',
  "attempts"       INTEGER      NOT NULL DEFAULT 0,
  "lastErrorCode"  TEXT,
  "lastError"      TEXT,
  "driveFileId"    TEXT,
  "intentId"       TEXT,
  "startedAt"      TIMESTAMP(3),
  "finishedAt"     TIMESTAMP(3),
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupRunItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BackupRunItem_runId_itemKind_artifactKey_key" ON "BackupRunItem"("runId", "itemKind", "artifactKey");
CREATE INDEX IF NOT EXISTS "BackupRunItem_status_idx" ON "BackupRunItem"("status");
CREATE INDEX IF NOT EXISTS "BackupRunItem_projectId_idx" ON "BackupRunItem"("projectId");

CREATE TABLE IF NOT EXISTS "BackupUploadIntent" (
  "id"                 TEXT         NOT NULL,
  "runId"              TEXT         NOT NULL,
  "runItemId"          TEXT         NOT NULL,
  "fenceToken"         BIGINT       NOT NULL,
  "artifactKind"       TEXT         NOT NULL,
  "operation"          TEXT         NOT NULL,
  "driveFileId"        TEXT         NOT NULL,
  "parentFolderId"     TEXT         NOT NULL,
  "fileName"           TEXT         NOT NULL,
  "generation"         BIGINT       NOT NULL,
  "artifactSha256"     TEXT         NOT NULL,
  "artifactMd5"        TEXT         NOT NULL,
  "sizeBytes"          INTEGER      NOT NULL,
  "state"              TEXT         NOT NULL DEFAULT 'PREPARED',
  "httpStatus"         INTEGER,
  "responseMd5"        TEXT,
  "responseRevisionId" TEXT,
  "error"              TEXT,
  "sentAt"             TIMESTAMP(3),
  "resolvedAt"         TIMESTAMP(3),
  "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupUploadIntent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BackupUploadIntent_runItemId_idx" ON "BackupUploadIntent"("runItemId");
CREATE INDEX IF NOT EXISTS "BackupUploadIntent_state_idx" ON "BackupUploadIntent"("state");
CREATE INDEX IF NOT EXISTS "BackupUploadIntent_driveFileId_idx" ON "BackupUploadIntent"("driveFileId");

CREATE TABLE IF NOT EXISTS "BackupFileRecord" (
  "id"             TEXT         NOT NULL,
  "artifactKind"   TEXT         NOT NULL,
  "projectId"      TEXT,
  "backupDate"     DATE,
  "driveFileId"    TEXT         NOT NULL,
  "parentFolderId" TEXT         NOT NULL,
  "fileName"       TEXT         NOT NULL,
  "generation"     BIGINT       NOT NULL,
  "incarnationId"  TEXT         NOT NULL,
  "artifactSha256" TEXT         NOT NULL,
  "artifactMd5"    TEXT         NOT NULL,
  "sizeBytes"      INTEGER      NOT NULL,
  "dataSha256"     TEXT         NOT NULL,
  "intentId"       TEXT,
  "runId"          TEXT,
  "headRevisionId" TEXT,
  "degraded"       BOOLEAN      NOT NULL DEFAULT false,
  "verifiedAt"     TIMESTAMP(3) NOT NULL,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupFileRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BackupFileRecord_projectId_idx" ON "BackupFileRecord"("projectId");
CREATE INDEX IF NOT EXISTS "BackupFileRecord_backupDate_idx" ON "BackupFileRecord"("backupDate");
CREATE INDEX IF NOT EXISTS "BackupFileRecord_driveFileId_idx" ON "BackupFileRecord"("driveFileId");

CREATE TABLE IF NOT EXISTS "BackupDriveFolder" (
  "id"                  TEXT         NOT NULL,
  "folderKey"           TEXT         NOT NULL,
  "driveFolderId"       TEXT         NOT NULL,
  "parentDriveFolderId" TEXT         NOT NULL,
  "name"                TEXT         NOT NULL,
  "projectId"           TEXT,
  "status"              TEXT         NOT NULL DEFAULT 'PENDING',
  "verifiedAt"          TIMESTAMP(3),
  "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupDriveFolder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BackupDriveFolder_folderKey_key" ON "BackupDriveFolder"("folderKey");
CREATE UNIQUE INDEX IF NOT EXISTS "BackupDriveFolder_driveFolderId_key" ON "BackupDriveFolder"("driveFolderId");

CREATE TABLE IF NOT EXISTS "ProjectBackupState" (
  "projectId"               TEXT         NOT NULL,
  "projectCode"             TEXT         NOT NULL,
  "projectName"             TEXT         NOT NULL,
  "folderKey"               TEXT,
  "driveFileId"             TEXT,
  "acceptedGeneration"      BIGINT       NOT NULL DEFAULT 0,
  "acceptedSnapshotId"      TEXT,
  "acceptedSha256"          TEXT,
  "acceptedMd5"             TEXT,
  "acceptedDataSha256"      TEXT,
  "acceptedIntentId"        TEXT,
  "acceptedIncarnationId"   TEXT,
  "acceptedAt"              TIMESTAMP(3),
  "confirmedGeneration"     BIGINT       NOT NULL DEFAULT 0,
  "confirmedAt"             TIMESTAMP(3),
  "latestStagedGeneration"  BIGINT       NOT NULL DEFAULT 0,
  "lifecycle"               TEXT         NOT NULL DEFAULT 'ACTIVE',
  "deletedDetectedAt"       TIMESTAMP(3),
  "deletedRecordFileId"     TEXT,
  "deletedRecordVerifiedAt" TIMESTAMP(3),
  "degraded"                BOOLEAN      NOT NULL DEFAULT false,
  "degradedReason"          TEXT,
  "overwriteApprovedMd5"    TEXT,
  "lastErrorCode"           TEXT,
  "lastError"               TEXT,
  "createdAt"               TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"               TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProjectBackupState_pkey" PRIMARY KEY ("projectId")
);
CREATE INDEX IF NOT EXISTS "ProjectBackupState_lifecycle_idx" ON "ProjectBackupState"("lifecycle");

CREATE TABLE IF NOT EXISTS "DailyBackup" (
  "backupDate"     DATE         NOT NULL,
  "runId"          TEXT,
  "snapshotId"     TEXT,
  "generation"     BIGINT,
  "status"         TEXT         NOT NULL DEFAULT 'CAPTURED',
  "driveFileId"    TEXT,
  "artifactSha256" TEXT,
  "artifactMd5"    TEXT,
  "sizeBytes"      INTEGER,
  "capturedAt"     TIMESTAMP(3),
  "verifiedAt"     TIMESTAMP(3),
  "attempts"       INTEGER      NOT NULL DEFAULT 0,
  "lastErrorCode"  TEXT,
  "lastError"      TEXT,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DailyBackup_pkey" PRIMARY KEY ("backupDate")
);
CREATE INDEX IF NOT EXISTS "DailyBackup_status_idx" ON "DailyBackup"("status");

CREATE TABLE IF NOT EXISTS "BackupTombstone" (
  "ordinal"         BIGSERIAL    NOT NULL,
  "eventId"         TEXT         NOT NULL,
  "incarnationId"   TEXT         NOT NULL,
  "txid"            BIGINT       NOT NULL,
  "occurrence"      INTEGER      NOT NULL DEFAULT 0,
  "eventKind"       TEXT         NOT NULL,
  "tableName"       TEXT         NOT NULL,
  "rowId"           TEXT         NOT NULL,
  "projectId"       TEXT,
  "parentTable"     TEXT,
  "parentId"        TEXT,
  "viaCascade"      BOOLEAN      NOT NULL DEFAULT false,
  "clearedColumn"   TEXT,
  "clearedValue"    TEXT,
  "rowData"         JSONB,
  "dbUser"          TEXT,
  "applicationName" TEXT,
  "occurredAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupTombstone_pkey" PRIMARY KEY ("ordinal")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BackupTombstone_eventId_key" ON "BackupTombstone"("eventId");
CREATE INDEX IF NOT EXISTS "BackupTombstone_projectId_idx" ON "BackupTombstone"("projectId");
CREATE INDEX IF NOT EXISTS "BackupTombstone_tableName_rowId_idx" ON "BackupTombstone"("tableName", "rowId");
CREATE INDEX IF NOT EXISTS "BackupTombstone_incarnationId_txid_idx" ON "BackupTombstone"("incarnationId", "txid");

CREATE TABLE IF NOT EXISTS "BackupAnomaly" (
  "id"               TEXT         NOT NULL,
  "kind"             TEXT         NOT NULL,
  "severity"         TEXT         NOT NULL DEFAULT 'WARNING',
  "status"           TEXT         NOT NULL DEFAULT 'OPEN',
  "projectId"        TEXT,
  "backupDate"       DATE,
  "driveFileId"      TEXT,
  "runId"            TEXT,
  "message"          TEXT         NOT NULL,
  "details"          JSONB,
  "decision"         TEXT,
  "decisionNote"     TEXT,
  "resolvedByUserId" TEXT,
  "resolvedAt"       TIMESTAMP(3),
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BackupAnomaly_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BackupAnomaly_status_idx" ON "BackupAnomaly"("status");
CREATE INDEX IF NOT EXISTS "BackupAnomaly_projectId_idx" ON "BackupAnomaly"("projectId");

-- Foreign keys between backup tables only. Nothing references business tables, so backup data can never
-- cascade-delete business rows and business deletes are never blocked by backup rows.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BackupSnapshotChunk_snapshotId_fkey') THEN
    ALTER TABLE "BackupSnapshotChunk" ADD CONSTRAINT "BackupSnapshotChunk_snapshotId_fkey"
      FOREIGN KEY ("snapshotId") REFERENCES "BackupSnapshot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BackupRunItem_runId_fkey') THEN
    ALTER TABLE "BackupRunItem" ADD CONSTRAINT "BackupRunItem_runId_fkey"
      FOREIGN KEY ("runId") REFERENCES "BackupRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- ---------------------------------------------------------------------------------------------------
-- 2. Functions
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION jb_backup_current_incarnation() RETURNS TEXT
LANGUAGE plpgsql STABLE AS $fn$
DECLARE
  v TEXT;
BEGIN
  SELECT "incarnationId" INTO v FROM "BackupState" WHERE "id" = 'PRIMARY';
  IF v IS NULL OR v = '' THEN
    RAISE EXCEPTION 'JB_BACKUP_INCARNATION_MISSING: backup incarnation is missing; protected deletes are blocked until it is restored';
  END IF;
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION jb_backup_insert_tombstone(
  p_kind TEXT, p_table TEXT, p_row_id TEXT, p_project_id TEXT, p_parent_table TEXT, p_parent_id TEXT,
  p_column TEXT, p_value TEXT, p_row JSONB
) RETURNS VOID
LANGUAGE plpgsql AS $fn$
DECLARE
  v_inc   TEXT   := jb_backup_current_incarnation();
  v_txid  BIGINT := pg_current_xact_id()::text::bigint;
  v_occ   INTEGER;
  v_event TEXT;
BEGIN
  IF p_row_id IS NULL THEN
    RAISE EXCEPTION 'JB_BACKUP_TOMBSTONE_NO_ID: % row without id cannot be tombstoned', p_table;
  END IF;
  -- Deterministic per-transaction ordinal: only this transaction can write rows with this txid.
  SELECT count(*) INTO v_occ FROM "BackupTombstone"
   WHERE "incarnationId" = v_inc AND "txid" = v_txid AND "tableName" = p_table AND "rowId" = p_row_id
     AND "eventKind" = p_kind AND coalesce("clearedColumn", '') = coalesce(p_column, '');
  v_event := encode(sha256(convert_to(concat_ws('|', v_inc, v_txid::text, p_table, p_row_id, p_kind,
                                                coalesce(p_column, ''), v_occ::text), 'UTF8')), 'hex');
  INSERT INTO "BackupTombstone" ("eventId", "incarnationId", "txid", "occurrence", "eventKind", "tableName", "rowId",
                                 "projectId", "parentTable", "parentId", "viaCascade", "clearedColumn", "clearedValue",
                                 "rowData", "dbUser", "applicationName", "occurredAt")
  VALUES (v_event, v_inc, v_txid, v_occ, p_kind, p_table, p_row_id, p_project_id, p_parent_table, p_parent_id,
          pg_trigger_depth() > 1, p_column, p_value, p_row, current_user,
          left(coalesce(current_setting('application_name', true), ''), 120), clock_timestamp() AT TIME ZONE 'UTC');
END
$fn$;

-- Resolves the projectId of a parent row that may already have been deleted earlier in this transaction (cascade).
CREATE OR REPLACE FUNCTION jb_backup_parent_project(p_parent_table TEXT, p_parent_id TEXT) RETURNS TEXT
LANGUAGE plpgsql AS $fn$
DECLARE
  v TEXT;
BEGIN
  IF p_parent_id IS NULL THEN
    RETURN NULL;
  END IF;
  EXECUTE format('SELECT "projectId" FROM %I WHERE "id" = $1', p_parent_table) INTO v USING p_parent_id;
  IF v IS NULL THEN
    SELECT "projectId" INTO v FROM "BackupTombstone"
     WHERE "tableName" = p_parent_table AND "rowId" = p_parent_id AND "eventKind" = 'ROW_DELETED'
     ORDER BY "ordinal" DESC LIMIT 1;
  END IF;
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION jb_backup_tombstone_on_delete() RETURNS TRIGGER
LANGUAGE plpgsql AS $fn$
DECLARE
  r              JSONB := to_jsonb(OLD);
  v_project      TEXT;
  v_parent_table TEXT;
  v_parent_id    TEXT;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'Project' THEN
      v_project := r->>'id';
    WHEN 'QuotationItem' THEN
      v_parent_table := 'Quotation';      v_parent_id := r->>'quotationId';
    WHEN 'BudgetRevision' THEN
      v_parent_table := 'Budget';         v_parent_id := r->>'budgetId';
    WHEN 'ExpenseHistory' THEN
      v_parent_table := 'Expense';        v_parent_id := r->>'expenseId';
    WHEN 'MaterialHistory' THEN
      v_parent_table := 'MaterialRecord'; v_parent_id := r->>'materialRecordId';
    WHEN 'User' THEN
      -- Privacy at source: never keep credentials or contact details of ERP users.
      r := jsonb_build_object('id', r->'id', 'fullName', r->'fullName', 'role', r->'role', 'isActive', r->'isActive',
                              'createdAt', r->'createdAt', 'updatedAt', r->'updatedAt');
    WHEN 'AuditLog' THEN
      r := r - 'ipAddress' - 'userAgent' - 'userEmail';
    ELSE
      v_project := r->>'projectId';
  END CASE;

  IF v_parent_table IS NOT NULL THEN
    v_project := jb_backup_parent_project(v_parent_table, v_parent_id);
  END IF;

  PERFORM jb_backup_insert_tombstone('ROW_DELETED', TG_TABLE_NAME, r->>'id', v_project, v_parent_table, v_parent_id,
                                     NULL, NULL, r);
  RETURN OLD;
END
$fn$;

-- Records references cleared by ON DELETE SET NULL. BEFORE trigger: it runs synchronously inside the referential
-- action, so pg_trigger_depth() > 1 identifies RI-driven updates; ordinary application edits are not reported.
-- (An AFTER trigger would be queued to the outer statement and could not tell the two apart.)
--
-- so ordinary application edits are not reported as deletions.
CREATE OR REPLACE FUNCTION jb_backup_reference_cleared() RETURNS TRIGGER
LANGUAGE plpgsql AS $fn$
DECLARE
  o   JSONB := to_jsonb(OLD);
  n   JSONB := to_jsonb(NEW);
  col TEXT;
BEGIN
  IF pg_trigger_depth() <= 1 THEN
    RETURN NEW;
  END IF;
  FOREACH col IN ARRAY TG_ARGV LOOP
    IF (o->>col) IS NOT NULL AND (n->>col) IS NULL THEN
      PERFORM jb_backup_insert_tombstone('REFERENCE_CLEARED', TG_TABLE_NAME, o->>'id', o->>'projectId', NULL, NULL,
                                         col, o->>col, NULL);
    END IF;
  END LOOP;
  RETURN NEW;
END
$fn$;

CREATE OR REPLACE FUNCTION jb_backup_block_truncate() RETURNS TRIGGER
LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'JB_BACKUP_TRUNCATE_BLOCKED: TRUNCATE on "%" is blocked (it would bypass backup tombstones). Use DELETE.', TG_TABLE_NAME;
END
$fn$;

CREATE OR REPLACE FUNCTION jb_backup_block_mutation() RETURNS TRIGGER
LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'JB_BACKUP_APPEND_ONLY: % on "%" is not allowed (append-only backup ledger)', TG_OP, TG_TABLE_NAME;
END
$fn$;

CREATE OR REPLACE FUNCTION jb_backup_block_delete() RETURNS TRIGGER
LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'JB_BACKUP_DELETE_BLOCKED: DELETE on "%" is not allowed', TG_TABLE_NAME;
END
$fn$;

CREATE OR REPLACE FUNCTION jb_backup_state_guard() RETURNS TRIGGER
LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW."id" <> 'PRIMARY' THEN
    RAISE EXCEPTION 'JB_BACKUP_STATE_SINGLETON: BackupState only allows id PRIMARY';
  END IF;
  IF NEW."incarnationId" IS NULL OR NEW."incarnationId" = '' THEN
    RAISE EXCEPTION 'JB_BACKUP_INCARNATION_MISSING: BackupState.incarnationId cannot be empty';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "BackupIncarnation" WHERE "id" = NEW."incarnationId" AND "seq" = NEW."incarnationSeq") THEN
    RAISE EXCEPTION 'JB_BACKUP_INCARNATION_UNKNOWN: incarnation % (seq %) is not in BackupIncarnation', NEW."incarnationId", NEW."incarnationSeq";
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."lastGeneration" < OLD."lastGeneration" THEN
      RAISE EXCEPTION 'JB_BACKUP_GENERATION_REGRESSION: lastGeneration cannot decrease (% -> %)', OLD."lastGeneration", NEW."lastGeneration";
    END IF;
    IF NEW."generationFloor" < OLD."generationFloor" THEN
      RAISE EXCEPTION 'JB_BACKUP_GENERATION_REGRESSION: generationFloor cannot decrease';
    END IF;
    IF NEW."incarnationSeq" < OLD."incarnationSeq" THEN
      RAISE EXCEPTION 'JB_BACKUP_INCARNATION_REGRESSION: incarnationSeq cannot decrease';
    END IF;
  END IF;
  NEW."updatedAt" := now() AT TIME ZONE 'UTC';
  RETURN NEW;
END
$fn$;

CREATE OR REPLACE FUNCTION jb_backup_project_state_guard() RETURNS TRIGGER
LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW."acceptedGeneration" < OLD."acceptedGeneration" THEN
    RAISE EXCEPTION 'JB_BACKUP_STALE_ACCEPT: acceptedGeneration for project % cannot decrease (% -> %)',
      OLD."projectId", OLD."acceptedGeneration", NEW."acceptedGeneration";
  END IF;
  IF OLD."lifecycle" = 'DELETED_RECORDED' AND NEW."lifecycle" <> 'DELETED_RECORDED' THEN
    RAISE EXCEPTION 'JB_BACKUP_DELETED_RECORD_FINAL: project % already has a verified deleted-project record', OLD."projectId";
  END IF;
  IF OLD."deletedRecordFileId" IS NOT NULL AND NEW."deletedRecordFileId" IS DISTINCT FROM OLD."deletedRecordFileId" THEN
    RAISE EXCEPTION 'JB_BACKUP_DELETED_RECORD_FINAL: deletedRecordFileId for project % is immutable', OLD."projectId";
  END IF;
  NEW."updatedAt" := now() AT TIME ZONE 'UTC';
  RETURN NEW;
END
$fn$;

CREATE OR REPLACE FUNCTION jb_backup_daily_guard() RETURNS TRIGGER
LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD."snapshotId" IS NOT NULL AND NEW."snapshotId" IS DISTINCT FROM OLD."snapshotId" THEN
    RAISE EXCEPTION 'JB_BACKUP_DAILY_SNAPSHOT_FIXED: daily backup % is bound to snapshot %', OLD."backupDate", OLD."snapshotId";
  END IF;
  IF OLD."generation" IS NOT NULL AND NEW."generation" IS DISTINCT FROM OLD."generation" THEN
    RAISE EXCEPTION 'JB_BACKUP_DAILY_SNAPSHOT_FIXED: daily backup % generation is fixed', OLD."backupDate";
  END IF;
  IF OLD."driveFileId" IS NOT NULL AND NEW."driveFileId" IS DISTINCT FROM OLD."driveFileId" THEN
    RAISE EXCEPTION 'JB_BACKUP_DAILY_IMMUTABLE: daily backup % file id is fixed', OLD."backupDate";
  END IF;
  IF OLD."status" = 'VERIFIED' AND (NEW."status" <> 'VERIFIED'
      OR NEW."artifactSha256" IS DISTINCT FROM OLD."artifactSha256"
      OR NEW."artifactMd5" IS DISTINCT FROM OLD."artifactMd5"
      OR NEW."verifiedAt" IS DISTINCT FROM OLD."verifiedAt") THEN
    RAISE EXCEPTION 'JB_BACKUP_DAILY_IMMUTABLE: verified daily backup % cannot change', OLD."backupDate";
  END IF;
  NEW."updatedAt" := now() AT TIME ZONE 'UTC';
  RETURN NEW;
END
$fn$;

-- Staged chunks may be purged by retention, but never while they are still needed.
CREATE OR REPLACE FUNCTION jb_backup_chunk_delete_guard() RETURNS TRIGGER
LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD."artifactKind" = 'PROJECT_DATA' AND EXISTS (
       SELECT 1 FROM "ProjectBackupState" s
        WHERE s."projectId" = OLD."projectId" AND s."acceptedSnapshotId" = OLD."snapshotId") THEN
    RAISE EXCEPTION 'JB_BACKUP_CHUNK_PINNED: chunk is the accepted backup of project %', OLD."projectId";
  END IF;
  IF OLD."artifactKind" = 'DAILY' AND EXISTS (
       SELECT 1 FROM "DailyBackup" d
        WHERE d."snapshotId" = OLD."snapshotId" AND d."status" NOT IN ('VERIFIED', 'ABANDONED')) THEN
    RAISE EXCEPTION 'JB_BACKUP_CHUNK_PINNED: chunk belongs to an unverified daily backup';
  END IF;
  IF OLD."artifactKind" = 'DELETED_PROJECT' AND EXISTS (
       SELECT 1 FROM "ProjectBackupState" s
        WHERE s."projectId" = OLD."projectId" AND s."deletedRecordVerifiedAt" IS NULL) THEN
    RAISE EXCEPTION 'JB_BACKUP_CHUNK_PINNED: chunk belongs to an unverified deleted-project record';
  END IF;
  IF EXISTS (
       SELECT 1 FROM "BackupRunItem" i
        WHERE i."snapshotId" = OLD."snapshotId" AND i."itemKind" = OLD."artifactKind" AND i."artifactKey" = OLD."artifactKey"
          AND i."status" NOT IN ('VERIFIED', 'UNCHANGED', 'SUPERSEDED', 'ABANDONED')) THEN
    RAISE EXCEPTION 'JB_BACKUP_CHUNK_PINNED: chunk is pending in an unfinished run';
  END IF;
  RETURN OLD;
END
$fn$;

-- ---------------------------------------------------------------------------------------------------
-- 3. Seed the singleton state and the first incarnation (only when absent)
-- ---------------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_inc TEXT := gen_random_uuid()::text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "BackupState" WHERE "id" = 'PRIMARY') THEN
    INSERT INTO "BackupIncarnation" ("id", "seq", "predecessorId", "reason", "generationFloor")
    VALUES (v_inc, 1, NULL, 'INITIAL: created by 2026-11-30_backup_foundation.sql', 0);
    INSERT INTO "BackupState" ("id", "incarnationId", "incarnationSeq", "instanceId")
    VALUES ('PRIMARY', v_inc, 1, gen_random_uuid()::text);
  END IF;
END $$;

-- ---------------------------------------------------------------------------------------------------
-- 4. Triggers (created only when missing, so re-running is harmless)
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION jb_backup_ensure_trigger(p_table TEXT, p_name TEXT, p_ddl TEXT) RETURNS VOID
LANGUAGE plpgsql AS $fn$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM pg_trigger t
        WHERE t.tgname = p_name AND t.tgrelid = format('%I', p_table)::regclass AND NOT t.tgisinternal) THEN
    EXECUTE p_ddl;
  END IF;
END
$fn$;

DO $$
DECLARE
  t TEXT;
  protected_tables TEXT[] := ARRAY['Project', 'Client', 'WorkPackage', 'Quotation', 'QuotationItem', 'Budget',
                                   'BudgetRevision', 'Expense', 'ExpenseHistory', 'LabourRecord', 'MaterialRecord',
                                   'MaterialHistory', 'ClientPayment', 'ProjectUpdate', 'ProjectAssignment', 'User',
                                   'AuditLog'];
  backup_tables TEXT[] := ARRAY['BackupState', 'BackupIncarnation', 'BackupRun', 'BackupSnapshot', 'BackupSnapshotChunk',
                                'BackupRunItem', 'BackupUploadIntent', 'BackupFileRecord', 'BackupDriveFolder',
                                'ProjectBackupState', 'DailyBackup', 'BackupTombstone', 'BackupAnomaly'];
BEGIN
  FOREACH t IN ARRAY protected_tables LOOP
    PERFORM jb_backup_ensure_trigger(t, 'jb_backup_tombstone',
      format('CREATE TRIGGER jb_backup_tombstone BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION jb_backup_tombstone_on_delete()', t));
    PERFORM jb_backup_ensure_trigger(t, 'jb_backup_no_truncate',
      format('CREATE TRIGGER jb_backup_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION jb_backup_block_truncate()', t));
  END LOOP;

  FOREACH t IN ARRAY backup_tables LOOP
    PERFORM jb_backup_ensure_trigger(t, 'jb_backup_no_truncate',
      format('CREATE TRIGGER jb_backup_no_truncate BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION jb_backup_block_truncate()', t));
  END LOOP;

  -- Append-only ledgers
  FOREACH t IN ARRAY ARRAY['BackupTombstone', 'BackupIncarnation', 'BackupFileRecord'] LOOP
    PERFORM jb_backup_ensure_trigger(t, 'jb_backup_append_only',
      format('CREATE TRIGGER jb_backup_append_only BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION jb_backup_block_mutation()', t));
  END LOOP;

  -- Never-delete tables (rows may be updated under guards)
  FOREACH t IN ARRAY ARRAY['BackupState', 'BackupRun', 'BackupSnapshot', 'BackupRunItem', 'BackupUploadIntent',
                           'BackupDriveFolder', 'ProjectBackupState', 'DailyBackup', 'BackupAnomaly'] LOOP
    PERFORM jb_backup_ensure_trigger(t, 'jb_backup_no_delete',
      format('CREATE TRIGGER jb_backup_no_delete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION jb_backup_block_delete()', t));
  END LOOP;

  PERFORM jb_backup_ensure_trigger('BackupState', 'jb_backup_state_guard',
    'CREATE TRIGGER jb_backup_state_guard BEFORE INSERT OR UPDATE ON "BackupState" FOR EACH ROW EXECUTE FUNCTION jb_backup_state_guard()');
  PERFORM jb_backup_ensure_trigger('ProjectBackupState', 'jb_backup_project_state_guard',
    'CREATE TRIGGER jb_backup_project_state_guard BEFORE UPDATE ON "ProjectBackupState" FOR EACH ROW EXECUTE FUNCTION jb_backup_project_state_guard()');
  PERFORM jb_backup_ensure_trigger('DailyBackup', 'jb_backup_daily_guard',
    'CREATE TRIGGER jb_backup_daily_guard BEFORE UPDATE ON "DailyBackup" FOR EACH ROW EXECUTE FUNCTION jb_backup_daily_guard()');
  PERFORM jb_backup_ensure_trigger('BackupSnapshotChunk', 'jb_backup_chunk_delete_guard',
    'CREATE TRIGGER jb_backup_chunk_delete_guard BEFORE DELETE ON "BackupSnapshotChunk" FOR EACH ROW EXECUTE FUNCTION jb_backup_chunk_delete_guard()');

  -- ON DELETE SET NULL references (recorded only when cleared by a referential action)
  PERFORM jb_backup_ensure_trigger('Quotation', 'jb_backup_ref_cleared',
    'CREATE TRIGGER jb_backup_ref_cleared BEFORE UPDATE ON "Quotation" FOR EACH ROW EXECUTE FUNCTION jb_backup_reference_cleared(''workPackageId'')');
  PERFORM jb_backup_ensure_trigger('Budget', 'jb_backup_ref_cleared',
    'CREATE TRIGGER jb_backup_ref_cleared BEFORE UPDATE ON "Budget" FOR EACH ROW EXECUTE FUNCTION jb_backup_reference_cleared(''quotationId'')');
  PERFORM jb_backup_ensure_trigger('Expense', 'jb_backup_ref_cleared',
    'CREATE TRIGGER jb_backup_ref_cleared BEFORE UPDATE ON "Expense" FOR EACH ROW EXECUTE FUNCTION jb_backup_reference_cleared(''workPackageId'', ''reviewedById'', ''paymentVerifiedById'')');
  PERFORM jb_backup_ensure_trigger('LabourRecord', 'jb_backup_ref_cleared',
    'CREATE TRIGGER jb_backup_ref_cleared BEFORE UPDATE ON "LabourRecord" FOR EACH ROW EXECUTE FUNCTION jb_backup_reference_cleared(''workPackageId'', ''reviewedById'', ''expenseId'')');
  PERFORM jb_backup_ensure_trigger('MaterialRecord', 'jb_backup_ref_cleared',
    'CREATE TRIGGER jb_backup_ref_cleared BEFORE UPDATE ON "MaterialRecord" FOR EACH ROW EXECUTE FUNCTION jb_backup_reference_cleared(''workPackageId'', ''verifiedById'', ''expenseId'')');
  PERFORM jb_backup_ensure_trigger('ClientPayment', 'jb_backup_ref_cleared',
    'CREATE TRIGGER jb_backup_ref_cleared BEFORE UPDATE ON "ClientPayment" FOR EACH ROW EXECUTE FUNCTION jb_backup_reference_cleared(''quotationId'')');
  PERFORM jb_backup_ensure_trigger('AuditLog', 'jb_backup_ref_cleared',
    'CREATE TRIGGER jb_backup_ref_cleared BEFORE UPDATE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION jb_backup_reference_cleared(''userId'')');
END $$;

COMMIT;

# Google Drive Backup — Final Engineering Design (Stage 0)

Status: **final** — implementation follows this document. Items that cannot be proven from the repository or a local
database are marked **UNVERIFIED** with the evidence needed.

## 1. Repository facts this design depends on

| Fact | Consequence |
|---|---|
| No API route deletes a `Project`. Deletes exist for Expense (+ExpenseHistory), LabourRecord, MaterialRecord (+MaterialHistory cascade), ClientPayment, WorkPackage (empty only), ProjectAssignment. | Project deletion can only happen in SQL (Neon console, scripts). Tombstones **must** be PostgreSQL triggers, not app code. |
| `Project` deletion cascades to Client, WorkPackage, Quotation→QuotationItem, Budget→BudgetRevision, Expense→ExpenseHistory, LabourRecord, MaterialRecord→MaterialHistory, ClientPayment, ProjectUpdate, ProjectAssignment, SystemAlert. Several FKs are `SET NULL`. | Row-level triggers on every child table; `SET NULL` captured by an UPDATE trigger that fires only inside an RI action (`pg_trigger_depth() > 1`). |
| Schema ships as idempotent SQL in `backend/prisma/manual-migrations`; prod was built with `db push`. | New file `2026-11-30_backup_foundation.sql`; Prisma models added so `migrate diff` stays empty. Triggers/functions are invisible to Prisma (no drift). |
| Stage 1 OAuth: `drive.file` scope, refresh token AES-256-GCM in `GoogleDriveConnection`, root folder chosen with Picker. | Backup only touches files/folders it created (drive.file guarantees that). Access tokens come from `GoogleDriveAuthService.getValidAccessToken()`; Stage 1 code is not modified. |
| `DATABASE_URL` is the Neon **pooled** (PgBouncer, transaction mode) endpoint. | No session-level advisory locks. All ordering uses row locks / REPEATABLE READ conflicts inside one transaction. |
| Render filesystem is ephemeral; free instances may sleep. | All state lives in PostgreSQL. Work is resumable in short slices; GitHub Actions warms the service and drives slices. |

## 2. Snapshot and generation ordering (stale-write resolution)

* One capture = one `REPEATABLE READ` transaction on one pg connection. Its **first statement** is
  `UPDATE "BackupState" SET "lastGeneration" = GREATEST(lastGeneration, generationFloor) + 1`.
  That statement both fixes the snapshot and row-locks the counter. If another capture committed after our snapshot
  was taken, PostgreSQL raises `40001` and we retry. Therefore **generation order == snapshot order**, proven by the
  database rather than by timing.
* All business tables are read in that same snapshot; project artifacts, the daily artifact and any deleted-project
  artifacts are built, sanitized, secret-scanned, hashed and **staged** (chunked rows) in the same transaction.
  Either the whole snapshot is staged or nothing is.
* Per project, `ProjectBackupState.acceptedGeneration` is advanced only by compare-and-set
  (`WHERE acceptedGeneration < :g`) in a transaction that also checks the run's **fencing token**.
* Workers hold a lease on the run (`leaseToken` bigint incremented on every acquisition, 5-minute expiry). Every state
  write is conditioned on the token; a stale worker's DB writes are rejected.
* **Known limit (cannot be removed):** Google Drive has no conditional writes in v3, so an HTTP request that already
  left a stale worker cannot be fenced. Mitigations: request timeout (90 s) far below lease expiry (5 min); fence check
  immediately before each send; every write carries `appProperties.jbIntentId/jbGeneration/jbSha256`; post-write
  verification; and **reconciliation** of every accepted file at the end of each run and the start of the next
  (a lower generation or foreign intent on Drive is re-written from the retained accepted chunk and logged as an
  anomaly). Drive revision history keeps every overwritten version, so no stale write destroys data.
* Older staged snapshots are not discarded because a newer one exists. Retention only purges chunks that are
  (a) not the accepted generation of any project, (b) not pending in an unfinished run, (c) not an unverified daily,
  and (d) older than `BACKUP_STAGING_RETENTION_DAYS` (default 14). A DB trigger enforces (a)–(c).
* If a newer generation fails to upload, the next attempt retries **that** generation (never an older one).
  If its staged chunk is unavailable/corrupt, the item fails with `SNAPSHOT_UNAVAILABLE`.
  **Degraded-recovery decision:** the recovery is a fresh capture (a new, higher generation), which always dominates an older
  staged copy. Older staged generations are never uploaded as "current". A daily whose original snapshot is lost is marked
  FAILED/missed for its date rather than substituted with later data.
* Unchanged projects (same data hash as the accepted file) are not re-uploaded; the Drive file is re-verified and the
  project is marked *confirmed current* at the new generation.

## 3. Database identity and incarnation

* **Identity** (`neon:<tenant_id>:<timeline_id>:<database>`) is read live from the server via
  `current_setting('neon.tenant_id'/'neon.timeline_id', true)`. A Neon branch has a different timeline, so a branch
  carrying a copy of production data and production Drive token cannot pass.
  Drive writes require all three to agree: live identity, `BackupState.boundIdentityHash`, and the `jbDbIdentity`
  property stamped on the Drive `Projects` folder; in production additionally `BACKUP_EXPECTED_DB_IDENTITY`.
  If the Neon settings cannot be read, identity is `UNVERIFIABLE` and **production Drive writes stay disabled**.
  **UNVERIFIED:** that these settings are readable by the application role on the production compute.
  Evidence needed: output of `SELECT name FROM pg_settings WHERE name LIKE 'neon.%'` on production (read-only; needs approval).
* **Sandbox** mode (`BACKUP_ENVIRONMENT=sandbox`, refused when `NODE_ENV=production`) uses
  `pg:<system_identifier|unknown>:<database>:<instanceId>`.
* **Incarnation:** `BackupState.incarnationId` + append-only `BackupIncarnation` history, created by the migration.
  Missing incarnation fails closed everywhere (tombstone trigger raises → the DELETE rolls back; runs refuse to start).
* **Regression detection (restore / promotion / rebuild):** the Drive `Projects` folder carries a witness
  (`jbIncarnation`, `jbMaxGen`, `jbMaxXid`). Preflight fails closed if, under the same incarnation, Drive has a higher
  generation than the DB, or the current 64-bit snapshot xmax (`pg_snapshot_xmax(pg_current_snapshot())`, xid8) is
  lower than a value already recorded. Recovery is the admin **controlled rotation** (typed confirmation + reason):
  new incarnation, predecessor recorded, `generationFloor = max(db, witness) + 1`.
  Rotation is also the documented manual step after any Neon restore, branch promotion, clone promotion or rebuild.

## 4. Tombstones

* `BEFORE DELETE` row triggers on Project, Client, WorkPackage, Quotation, QuotationItem, Budget, BudgetRevision,
  Expense, ExpenseHistory, LabourRecord, MaterialRecord, MaterialHistory, ClientPayment, ProjectUpdate,
  ProjectAssignment, User, AuditLog. Same transaction as the delete: if the tombstone insert fails, the delete fails.
* Cascades fire child triggers; `viaCascade = pg_trigger_depth() > 1`. Child rows whose parent is already gone resolve
  `projectId` from the parent's tombstone written earlier in the same transaction.
* `SET NULL` actions: `AFTER UPDATE` triggers record `REFERENCE_CLEARED` events (column + previous id) only when fired
  from an RI action.
* Identity: `eventId = sha256(incarnation|xid8|table|rowId|kind|column|occurrence)`, unique. `occurrence` counts
  earlier events for the same row in the same transaction, so re-deletes are distinct and replays are rejected.
  `ordinal` (bigserial) is for display order only and is **never** used as a watermark.
* Privacy at source: User tombstones keep only id/fullName/role/isActive/createdAt/updatedAt; AuditLog tombstones drop
  ipAddress/userAgent/userEmail.
* `BEFORE TRUNCATE` guards on all protected business and backup tables. Backup ledgers are append-only
  (UPDATE/DELETE raise). These guards stop application bugs and accidents; a database owner can still drop triggers —
  the dashboard verifies trigger presence on every load and runs fail closed if any is missing.

## 5. Artifacts

* `Projects/<CODE> - <NAME>/project-data.json` — one file per project, updated in place (Drive revisions keep history).
* `Projects/<CODE> - <NAME>/deleted-project-record.json` — created once (pre-generated ID), immutable, never followed
  by any write to `project-data.json`. Built from tombstones + the retained accepted chunk; every record is labelled
  `source: tombstone | lastBackup`, records in the last backup without a tombstone are listed as
  `deletedWithoutTombstone`, and missing inputs are stated, never invented.
* `Daily Complete Backups/YYYY/MM/YYYY-MM-DD.json` — date = IST date of the capture; bound to its snapshot at capture
  (DB trigger forbids changing it), so late completion uses the original snapshot. Never overwritten; `readOnly`
  content restriction applied best-effort.
* Every file: `manifest` (format, version, generation, incarnation, snapshot id, capturedAt, xid, identity hash,
  per-section counts + sha256, data sha256) + `data`. Canonical JSON (sorted keys) so hashes are reproducible.

## 6. Drive write protocol

1. Persist an **upload intent** (target id, name, parent, generation, sha256, md5, size, fence token) before sending.
2. Creates use **pre-generated file IDs** (`files.generateIds`), so a retried create cannot make a second file:
   ambiguous create → `GET id` → exists: verify; 404: resend with the same id.
   **UNVERIFIED:** generateIds + create-with-id under `drive.file` — verify in the sandbox account.
3. Updates first check the live file: owned by us (`jbApp`), `md5Checksum == jbMd5`, and `jbGeneration < g`.
   A manually edited or unknown file is never overwritten; an anomaly is raised for admin review.
4. Verification: id, parent, name, size, md5 (and sha256Checksum when Drive returns it), download → sha256, JSON parse,
   manifest identity, per-section counts and hashes.
5. Duplicate files are reported, never deleted. Nothing is ever deleted from Drive by the system.
6. Quota (`about.storageQuota`) checked in preflight; a run refuses to start below the safety margin.
7. Files above `BACKUP_MULTIPART_LIMIT_BYTES` use resumable uploads. Session start creates nothing (failure = definite).
   An interrupted PUT is followed by a status query (`Content-Range: bytes */N`): 200/201 → done (response was lost), 308 → resume
   from the committed offset, 404/410 → session expired → AMBIGUOUS, reconciled by file id + intent like any other write.
8. **Folder binding.** The backup tree is bound to the root folder it was created in; if the Picker folder changes, runs fail closed
   (`DRIVE_ROOT_CHANGED`). The first enable refuses a folder that already contains ERP backup folders (`DRIVE_FOLDER_IN_USE`), so a
   second database can never adopt or fork an existing tree. Sandbox mode refuses `BACKUP_PRODUCTION_ROOT_FOLDER_ID`.

## 7. Privacy

Users: allowlist `id, fullName, role, isActive, createdAt, updatedAt`. Recursive key denylist (password, hash, token,
session, secret, jwt, cookie, authorization, apiKey, clientSecret, encrypted*, ipAddress, userAgent, userEmail). Account-activity audit events are **never exported** (sign-in/out, password change/reset, Google Drive connection events, data exports —
matched by action name and by entity type; also dropped from deleted-project tombstone listings); business audit events are exported after sanitising. Audit
JSON strings are parsed and sanitized recursively; e-mail addresses in audit free text are masked; for USER/ENGINEER
audit entities email/phone/username keys are removed. Client contact data is kept. The serialized artifact is then
scanned (JWT, `ya29.`, `1//0`, `$argon2`, `$2b$`, PEM, `GOCSPX-`, AES envelope) — any hit fails the run closed.
Backup data is never returned to Site Engineers; every backup route is Admin-only except the secret-token automation
endpoints, which return status only.

## 8. Health model

A run is `COMPLETED` only when every item (daily, each project, each deleted project) is verified **and** final
reconciliation passes; otherwise `COMPLETED_WITH_ERRORS`. The dashboard reports each component separately (Drive
connection, identity, incarnation, tombstone triggers, daily + missed dates, project-wise staleness, deleted-project
records, quota, open anomalies); the overall status is the worst component, so a good daily cannot hide stale projects.

## 9. Scheduling

`.github/workflows/nightly-backup.yml`, cron `30 20 * * *` (02:00 IST) + `workflow_dispatch`, `concurrency` group,
warm-up of `/api/health`, `POST /api/backup/automation/nightly`, then `continue` calls until terminal (bounded), and a
non-zero exit unless the run is `COMPLETED`. The server also drives runs in the background; the lease makes double
driving harmless.

# Production migration execution plan — Google Drive backup foundation

Status: **EXECUTED 2026-12-01 — see §8 (execution record).** Sections 0–7 are the plan as approved. Anything further against production (Render variables, enabling backups) still needs separate owner approval.

Related: [`DESIGN.md`](DESIGN.md) · [`OPERATIONS.md`](OPERATIONS.md) · [`RESTORE_POINT_VERIFICATION.md`](RESTORE_POINT_VERIFICATION.md)

## 0. What will change

| | |
|---|---|
| Environment | Neon **production** branch, database `neondb`, direct (unpooled) endpoint `ep-frosty-moon-bi9zora7` |
| Objects created | 13 tables (`BackupState`, `BackupIncarnation`, `BackupRun`, `BackupSnapshot`, `BackupSnapshotChunk`, `BackupRunItem`, `BackupUploadIntent`, `BackupFileRecord`, `BackupDriveFolder`, `ProjectBackupState`, `DailyBackup`, `BackupTombstone`, `BackupAnomaly`), 13 functions, 70 triggers, 2 seed rows (1 `BackupState`, 1 `BackupIncarnation`) |
| Existing data | **No row of any existing table is modified.** The file has no `UPDATE`/`DELETE`/`DROP`/`TRUNCATE`/`ALTER` of existing objects; its only `INSERT`s are the two seed rows and one inside the tombstone trigger function. |
| Behaviour change | After the migration, deleting rows in 17 protected tables also writes a tombstone (same transaction); `TRUNCATE` on those tables is refused. Nothing in the ERP code uses `TRUNCATE`; existing deletes were regression-tested (299/306 backend tests pass; the 7 failures are pre-existing and identical without the migration). |
| Backups | Stay **disabled** (`BackupState.enabled = false`, no identity bound). Nothing is written to Google Drive by this migration. |
| Locking | `CREATE TRIGGER` takes a short `SHARE ROW EXCLUSIVE` lock per protected table. The runner sets `lock_timeout = 20s` and `statement_timeout = 120s`; on timeout the single transaction rolls back and nothing is changed. Run in a quiet period (see §1). |
| Expected duration | Seconds. |

## 1. Preconditions (owner)

1. **Restore point retained:** in the Neon console confirm `before-backup-migration-final` has no auto-delete/expiration. Both restore-point branches stay untouched.
2. **Quiet window:** choose a time when no Admin or Site Engineer is saving data (the deployed backend already contains the backup code; the Backup & Recovery page shows the "relation does not exist" error until this migration is applied). Live production data can change during the run; see §4 interpretation.
3. **Direct connection string** of the production branch (Neon console → Connection details → *uncheck* "Connection pooling") saved as the only content of
   `E:\ALS-Infonet\JB-Con\neon-production-direct.url.txt` (outside the git repository). Delete the file after the run.
4. **Local reference databases** (used for the structure comparison; needs a local PostgreSQL — never the production URL):
   ```
   cd backend
   git show 3c03883:backend/prisma/schema.prisma > <scratch>/schema_old.prisma     # schema before the backup models
   createdb jb_ref_old && createdb jb_ref_new                                          # local scratch server only
   DATABASE_URL=<local jb_ref_old> DIRECT_URL=<same> npx prisma db push --skip-generate --schema <scratch>/schema_old.prisma
   DATABASE_URL=<local jb_ref_new> DIRECT_URL=<same> npx prisma db push --skip-generate --schema <scratch>/schema_old.prisma
   psql <local jb_ref_new> -f prisma/manual-migrations/2026-11-30_backup_foundation.sql
   ```
   Save the two local URLs as `ref_old.url` and `ref_new.url` (one line each).
5. **Environment values** (from the read-only probe on 2026-11-30; they are identifiers, not secrets):
   `PROD_TENANT_ID=57018190ecd1c99dcb3f435499b4ab9f`, `PROD_TIMELINE_ID=e1e2908e07c36702a7acbf3a5fc87ed1`, `PROD_ENDPOINT=ep-frosty-moon-bi9zora7`,
   and `RESTORE_POINT_ACK=before-backup-migration-final`.

## 2. Step 1 — read-only pre-checks on production (needs approval #1)

```
cd backend
PROD_TENANT_ID=… PROD_TIMELINE_ID=… PROD_ENDPOINT=… RESTORE_POINT_ACK=before-backup-migration-final \
node scripts/backup_production_migration.js "E:/ALS-Infonet/JB-Con/neon-production-direct.url.txt" --production \
  --ref-old=<ref_old.url> --ref-new=<ref_new.url> --baseline-out=<scratch>/production-baseline.json
```
Without the explicit apply token `--production` is **always read-only**. It runs `BEGIN READ ONLY` … `ROLLBACK` only, writes the baseline file and stops.

Go / no-go (every item must PASS; any FAIL = stop, nothing was changed):
- host is the production endpoint, direct (not `-pooler`), `.neon.tech`;
- `neon.tenant_id` and `neon.timeline_id` equal the recorded production values (**this is production, not a branch**);
- PostgreSQL ≥ 13;
- `BackupState` does not exist (migration not applied yet);
- provenance: Stage 1 SQL creates `GoogleDriveConnection."updatedAt"` with `DEFAULT CURRENT_TIMESTAMP` (the only tolerated difference);
- all 22 existing tables' columns, indexes and constraints equal the reference built from the pre-backup Prisma schema (tolerating only the item above).

## 3. Step 2 — apply (needs approval #2, after Step 1 has been reviewed)

Same command plus the approval token and a note of the start time (UTC), which is the point-in-time reference for rollback option D:
```
… node scripts/backup_production_migration.js "<url file>" --production --apply=I-APPROVE-PRODUCTION-MIGRATION \
  --ref-old=<ref_old.url> --ref-new=<ref_new.url> --baseline-out=<scratch>/production-baseline.json
```
It repeats every Step 1 check, then runs `2026-11-30_backup_foundation.sql` (its own single transaction: `BEGIN … COMMIT`).
A failure at any point rolls the transaction back and leaves production unchanged.

## 4. Post-migration verification (printed by the same run)

1. 13 backup tables exist; one `BackupState` (`PRIMARY`) and one `BackupIncarnation` row; `enabled = false`, `boundIdentityHash` null, no regression flag; the other 11 backup tables empty.
2. 13 backup functions; exactly **70** triggers, set equal to the expected list, all enabled.
3. All 22 pre-existing tables: row counts and content hashes equal the baseline; columns, indexes, constraints, triggers, functions and enum types unchanged.
4. All 35 tables and the function/trigger definitions equal the verified reference (= Prisma schema + migration, empty Prisma diff).

**Interpretation on a live database:** the baseline and the post-check are taken at different moments. The migration itself changes no existing row. If check 3 reports a
difference, treat it as *"explain it"*, not an automatic rollback: the output names each table and its row counts; a plausible explanation is concurrent user activity
(typically `AuditLog`, `Session`). Any unexplained change to a business table (Project, Expense, Client payments, …) is a **stop** → investigate before anything else.

Then in the application (read-only, no data entry): sign in as Admin → **Backup & Recovery**. Expected: the `relation "BackupState" does not exist` error is gone; *Tombstone triggers 70/70*;
overall status *Disabled*; database identity still "Action required" until the Render variables are set (Step D, separate approval). Signing in must work (writes one `AuditLog` row).

## 5. Rollback procedure

Choose the least destructive option that solves the problem. All of them need the owner's approval; none is automatic.

| Situation | Action | Data impact |
|---|---|---|
| **A. Migration failed or timed out** | Nothing — the single transaction rolled back. Confirm `BackupState` does not exist (re-run Step 1). Fix the cause (usually a lock timeout → retry in a quieter window). | none |
| **B. Applied, but the ERP misbehaves (e.g. a delete or save errors)** | Remove the triggers and functions, keep all tables and data: <br>`node scripts/backup_run_sql_file.js <url file> prisma/manual-migrations/2026-11-30_backup_foundation_ROLLBACK.sql --expect-host=ep-frosty-moon-bi9zora7 --expect-timeline=e1e2908e07c36702a7acbf3a5fc87ed1` (dry run: identity check only) and again with `--execute=I-APPROVE-THIS-SQL`. <br>The database then behaves exactly as before (no tombstones, TRUNCATE allowed). The migration can be re-applied later; it is idempotent. Rehearsed locally: 70 triggers / 13 functions removed, 35 tables and data kept, re-apply restored all 70. | Backup tables stay (empty except 2 seed rows + any tombstones written meanwhile). No business data touched. |
| **C. Abandon the feature entirely** (after B) | `DROP TABLE` of the 13 backup tables in dependency order. **Destructive** (loses tombstone history): separate explicit approval and a fresh Neon branch first. Not prepared in advance on purpose. | Deletes backup ledgers only. |
| **D. Last resort — business data damaged** | Neon *Restore* of the production branch **to the timestamp just before Step 2 started** (point-in-time, recorded in §3); Neon creates its own backup of the pre-restore state. Do **not** restore from the `before-backup-migration-final` snapshot unless point-in-time is unavailable: that would discard every production write made after it. | Discards writes after the chosen timestamp. |

After any rollback: re-run Step 1 (read-only) to prove the state; backups remain disabled throughout.

## 6. After the migration (each separately approved)

- **Step D:** set `BACKUP_ENVIRONMENT=production`, `BACKUP_EXPECTED_DB_IDENTITY=neon:57018190ecd1c99dcb3f435499b4ab9f:e1e2908e07c36702a7acbf3a5fc87ed1:neondb`, `BACKUP_AUTOMATION_TOKEN=<openssl rand -hex 32>` on Render; restart.
  (The identity is production's, recorded by the read-only probe; confirm Render's `DATABASE_URL` is the same `ep-frosty-moon-bi9zora7` / `neondb` before saving it.)
- Enable backups, one manual run, GitHub secrets and the schedule: `OPERATIONS.md` §5 steps 6–8.
- Delete `neon-production-direct.url.txt` and the scratch baseline when finished.

## 7. Tooling (rehearsed)

| Script | Purpose | Rehearsal |
|---|---|---|
| `backend/scripts/backup_production_migration.js` | pre-checks → apply → verify; read-only unless `--production --apply=…` | 22/22 on the rehearsal branch; guard tests: refuses a production host without `--production`, `--production` without the restore-point acknowledgement, pooled hosts, and non-production hosts |
| `backend/scripts/backup_run_sql_file.js` | guarded runner for the reviewed rollback SQL | local rehearsal: dry-run, wrong-host abort, execute, re-apply |
| `backend/scripts/backup_identity_probe.ts` | read-only identity probe (already run once) | — |

The Prisma CLI cannot reach Neon from the deployment workstation (error P1001, independent of the database), which is why these scripts use the `pg` driver directly.

## 8. Execution record (2026-12-01)

| Item | Result |
|---|---|
| Target | production, database `neondb`, direct endpoint `ep-frosty-moon-bi9zora7` (no `-pooler`), PostgreSQL 18.7; `neon.tenant_id` = recorded tenant, `neon.timeline_id` = `e1e2908e07c36702a7acbf3a5fc87ed1` = recorded production timeline |
| Migration file | `backend/prisma/manual-migrations/2026-11-30_backup_foundation.sql`, 679 lines / 33,220 bytes, **sha256 `25a05ceeb77529964d1fd50118f0ff27ab1f9e8a68c96858859cd4e59a6828da`**; byte-identical to the committed version (`73e5650`) and to the version that passed 22/22 on the rehearsal branch. Rollback SQL sha256 `9a8de768a7e9ef147607b464a81326b3a7662e771d2d0f0b35ab4ff8d3216d90` (not run). |
| Step 1 (read-only pre-checks) | 05:20 UTC — all PASS; baseline 22 tables / 17 rows, 0 triggers, 0 functions; the 22 tables matched the pre-backup Prisma schema reference (only the approved `GoogleDriveConnection.updatedAt` default tolerated; provenance = `2026-11-29_google_drive_oauth.sql` line 22) |
| Restore point | `before-backup-migration-final` re-verified immediately before applying: connectable, `BackupState` absent, 22/22 tables **identical** to the production baseline taken seconds earlier. (Expiration setting cannot be read from here — owner to confirm in the Neon console.) |
| **Step 2 (apply)** | **2026-12-01T05:21:04Z → 05:21:37Z UTC** (≈ 10:51–10:52 IST). One transaction, no lock timeout. **Result: success, 22/22 checks passed** |
| Objects | 13 backup tables, 13 functions, exactly **70** triggers (set equals expected, all enabled); the only functions/triggers in schema `public` are the `jb_backup*` ones; 35 tables in total |
| Seed | one `BackupState` (`PRIMARY`, `enabled=false`, no identity bound, no regression, `lastGeneration=0`, no active run), one `BackupIncarnation` (`seq 1`, "INITIAL: created by 2026-11-30_backup_foundation.sql"); the other 11 backup tables are empty |
| Existing data | all 22 pre-existing tables: row counts and content hashes identical to the pre-apply baseline (checked by the runner and again independently afterwards); columns, indexes, constraints, triggers, functions and enum types unchanged; `GoogleDriveConnection` intact (1 row, CONNECTED, folder VERIFIED, token present) |
| Structure/definitions | all 35 tables and the 13 function bodies + 70 trigger definitions are byte-identical to the verified reference (pre-backup Prisma schema + this migration; empty Prisma diff) |
| Live activity | none between baseline (05:21:22Z) and the first verification (05:22Z). Later, explained owner activity only: `LOGIN` 05:39:47Z and 05:41:07Z, `GOOGLE_DRIVE_FOLDER_SELECTED` 05:45:23Z (which also updated the single `GoogleDriveConnection` row: `lastTokenRefreshAt`, `rootFolderVerifiedAt`, `updatedAt` = 05:45:23Z). No business table changed. |
| Backups | **remain disabled**. No Google Drive file was written or read for backup purposes; no Render/Vercel/GitHub change; nothing pushed or deployed |
| Restore points | both preserved and untouched: `before-backup-migration-final` (pristine, no backup objects) and `before-backup-migration-2026-11-30` (rehearsal, migrated) |
| Warnings | the Prisma CLI cannot reach Neon from the workstation (P1001); the runner uses the `pg` driver. `GoogleDriveConnection.updatedAt` default difference (approved, pre-existing). |

### Outstanding owner actions
1. Neon console: confirm `before-backup-migration-final` has no expiration/auto-delete (protect it if possible).
2. Delete `E:\ALS-Infonet\JB-Con
eon-production-direct.url.txt` (and the two restore-branch string files) when no longer needed; they are outside the repository.
3. Set `CORS_ORIGIN` on Render to include `https://jothy-builder-erp-2026.vercel.app` (login is blocked by CORS until then; unrelated to this migration).
4. Separate decisions, not started: Render variables (Step D below), Enable backups, first manual run, GitHub secrets/schedule.

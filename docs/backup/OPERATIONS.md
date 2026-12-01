# Google Drive Backup — Installation, Operation and Recovery

Design: [`DESIGN.md`](DESIGN.md). Everything below that touches production needs the owner's explicit approval.

## 1. What was built

| Part | Location |
|---|---|
| Migration (additive, idempotent) | `backend/prisma/manual-migrations/2026-11-30_backup_foundation.sql` |
| Rollback (drops triggers/functions only; keeps all data) | `backend/prisma/manual-migrations/2026-11-30_backup_foundation_ROLLBACK.sql` |
| Engine | `backend/src/backup/*` (snapshot, artifacts, sanitize, identity, drive, engine, health) |
| API | `backend/src/controllers/backupSystem.controller.ts`, routes in `backend/src/routes/backup.routes.ts` |
| Admin UI | `frontend/src/pages/admin/BackupRecoveryPage.tsx` + `components/admin/BackupDashboardCard.tsx`, `GoogleDriveBackupCard.tsx` (sidebar → Backup & Recovery, `/backup-recovery`, Admin only) |
| Scheduler | `.github/workflows/nightly-backup.yml` (`30 20 * * *` = 02:00 IST + manual dispatch, no polling) |
| Identity probe (read-only) | `backend/scripts/backup_identity_probe.ts` |
| Real-Drive sandbox check | `backend/scripts/backup_drive_sandbox_check.ts` (refuses non-local DBs and the production folder) |
| Tests (local DB + in-memory Drive) | `backend/tests/backup/*` (56 tests) |

Stage 1 OAuth code (`googleDriveAuth.service.ts`, `googleDriveBackup.controller.ts`, Picker, token encryption) is unchanged.

## 2. Installation

1. **Database** — apply the migration once per database (it is idempotent; safe to re-run):
   `cd backend && npx prisma db execute --file prisma/manual-migrations/2026-11-30_backup_foundation.sql --schema prisma/schema.prisma`
   then confirm `npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma` prints an empty migration.
   It creates 13 tables, the functions, **70 triggers**, one `BackupState` row and the first `BackupIncarnation`. Requires PostgreSQL ≥ 13.
2. **Backend** — set the variables in §3 and deploy. No new npm packages.
3. **Frontend** — deploy; the **Backup & Recovery** page (sidebar, Admin only) appears; the Google Drive connection and backup dashboard moved there from Reports & Exports.
4. **Google Drive** — the existing Stage 1 connection and Picker folder are used. Admin presses **Enable backups**.
5. **Scheduler** — add the GitHub secrets/variable in §3.

## 3. Configuration

### Render (backend)
| Variable | Required | Default | Purpose |
|---|---|---|---|
| `BACKUP_ENVIRONMENT` | yes | — | `production` (or `sandbox` on a non-production server). Unset ⇒ nothing is ever written. `sandbox` is ignored when `NODE_ENV=production`. |
| `BACKUP_EXPECTED_DB_IDENTITY` | production | — | `neon:<tenant>:<timeline>:<db>` printed by the identity probe. Mismatch ⇒ no writes. |
| `BACKUP_AUTOMATION_TOKEN` | for schedule | — | ≥ 32 chars (`openssl rand -hex 32`); same as the GitHub secret. Without it the automation endpoints answer 503. |
| `BACKUP_PRODUCTION_ROOT_FOLDER_ID` | sandbox only | — | Production ERP-Files id; a sandbox server refuses to write into it. |
| `BACKUP_STAGING_RETENTION_DAYS` | no | 14 | Age after which unpinned staged chunks are purged. |
| `BACKUP_QUOTA_MIN_FREE_BYTES` | no | 200 MB | Runs refuse to start below this free space. |
| `BACKUP_QUOTA_WARN_RATIO` | no | 0.9 | Dashboard warning threshold. |
| `BACKUP_MULTIPART_LIMIT_BYTES` | no | 4 MB | Files above this use resumable uploads. |
| `BACKUP_SLICE_MS` / `BACKUP_LEASE_MS` / `BACKUP_DRIVE_TIMEOUT_MS` | no | 40 s / 5 min / 90 s | Work slice, worker lease, per-request timeout (timeout must stay well below the lease). |
| `BACKUP_MAX_ITEM_ATTEMPTS` / `BACKUP_RETRY_BASE_MS` | no | 5 / 5 s | Per-item retries before an item is marked failed. |
| `BACKUP_CHUNK_CHARS` / `BACKUP_MISSED_LOOKBACK_DAYS` | no | 512 K / 60 | Staging chunk size; missed-daily window shown on the dashboard. |

Existing Stage 1 variables (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_TOKEN_ENCRYPTION_KEY`, `GOOGLE_PICKER_API_KEY`, …) stay as they are.

### GitHub repository
| Kind | Name | Value |
|---|---|---|
| Secret | `BACKUP_API_BASE_URL` | `https://erp-zyqr.onrender.com` (no trailing slash) |
| Secret | `BACKUP_AUTOMATION_TOKEN` | same as Render |
| Variable | `BACKUP_AUTOMATION_ENABLED` | `true` — only when scheduled backups should start. Manual dispatch works without it. |

The workflow wakes the backend, starts (or resumes) tonight's run, calls `continue` until the run is terminal (max 60 min; stops after ~5 min
if the run is blocked by the same error), and fails red unless the run ends `COMPLETED`. GitHub e-mails the repository owner on failure.

### Neon
No setting changes. The migration runs on the production branch.

### Google Drive
Backups go under the Picker-selected `ERP-Files` folder: `Projects/<CODE> - <NAME>/project-data.json`, `…/deleted-project-record.json`
and `Daily Complete Backups/YYYY/MM/YYYY-MM-DD.json`. With the `drive.file` scope the ERP sees only files it created; files you add by
hand are invisible to it and never touched. The backup tree is bound to the folder it was created in (see §6).

## 4. Verification before production

**Automated (done):** `backend/tests/backup` against a disposable local PostgreSQL and an in-memory Drive:
```
cd backend
DATABASE_URL=postgresql://postgres@localhost:55432/jb_backup_test DIRECT_URL=$DATABASE_URL npx vitest run tests/backup
```
(`tests/setup.ts` aborts unless the URL is local — the suites wipe tables.) The in-memory Drive proves engine logic only, **not** Google compatibility.

**Real Google sandbox (not yet done — needs a separate Google account):**
1. Run the backend locally against a **local** database; `npx prisma db push` and apply the migration.
2. Set `NODE_ENV=development`, `BACKUP_ENVIRONMENT=sandbox`, `BACKUP_PRODUCTION_ROOT_FOLDER_ID=<production ERP-Files id>` and the Stage 1 Google variables.
3. In the local UI connect the **sandbox** Google account and pick a sandbox folder.
4. `npx tsx scripts/backup_drive_sandbox_check.ts` — checks generateIds + create-with-id, duplicate-id rejection, md5/sha256,
   appProperties, in-place update revisions, resumable create/update and `contentRestrictions` against the real API. Exit 0 = all pass.
5. In the UI: *Enable backups*, *Run now*; confirm folders, `project-data.json`, `YYYY-MM-DD.json`; run again (unchanged projects are
   not rewritten); delete a test project in SQL and run again (`deleted-project-record.json` appears; `project-data.json` unchanged).

## 5. Production rollout — each step needs the owner's approval

| # | Action | Environment / objects | Changes data? | Rollback | Expected result |
|---|---|---|---|---|---|
| 1 | Create a Neon branch (restore point) from production | Neon project, new branch | No (new branch) | Delete the branch | Restore point exists |
| 2 | `DATABASE_URL=<prod> npx tsx scripts/backup_identity_probe.ts` | Production DB, `BEGIN READ ONLY` … `ROLLBACK` | No | — | Prints PG version and `BACKUP_EXPECTED_DB_IDENTITY`. If "NOT readable": stop — production writes stay disabled. |
| 3 | **DONE 2026-12-01** (see `PRODUCTION_MIGRATION_PLAN.md` §8). Apply the migration (§2.1) and run the diff | Production DB: 13 new tables, functions, 70 triggers, 1 `BackupState`, 1 `BackupIncarnation` | No existing row changes. Behaviour change: deletes write tombstones; TRUNCATE on protected tables is refused | `…_ROLLBACK.sql` (drops triggers/functions; keeps tables) | Diff prints "empty migration" |
| 4 | Set Render variables (§3) and deploy the backend | Render service | No | Remove vars / redeploy previous commit | `/api/health` OK; dashboard shows "Disabled" |
| 5 | Deploy the frontend | Vercel | No | Redeploy previous deployment | Automatic Backups card visible to Admin only |
| 6 | Admin presses **Enable backups** | Production DB (`BackupState`), production Drive (creates `Projects`, `Daily Complete Backups`) | Creates 2 folders | **Disable**; folders can stay | Identity bound; status shows next run |
| 7 | Admin presses **Run now**, checks files | Production Drive | Creates backup files only | Disable; files are plain JSON | Run `COMPLETED` |
| 8 | Add GitHub secrets, set `BACKUP_AUTOMATION_ENABLED=true` | GitHub repo | No | Unset the variable | Nightly run at 02:00 IST |

Status 2026-12-01: steps 1–7 are complete (migration, Render variables, enable, first run `COMPLETED`, 19/19 verifier checks). Step 8 (GitHub variable `BACKUP_AUTOMATION_ENABLED=true`) is the owner's switch; see §12.

## 6. Daily operation

* **Backup & Recovery** (sidebar) shows each component separately; overall status = worst component. **Check now** re-runs all
  pre-flight checks (identity, folder binding, witness, quota) and shows any blocker in red.
* **Retry** re-processes failed items of a run with the **same** snapshot (the daily keeps its date and content). An older generation
  is never written over a newer accepted one; it is marked *superseded*.
* **Resume** continues an interrupted run. **Abandon** stops a run; nothing on Drive is touched; an unfinished daily is recorded as missed.
* **Review items**: manually modified/missing/trashed files are never overwritten automatically. Decisions: *Allow overwrite*
  (Drive keeps the edited version in its revision history), *Recreate* (writes a new file), *Acknowledge*.
* **Review unknown files** lists items in backup folders the ledger does not know; it never changes them.
* Duplicates are reported, never deleted. The system never deletes anything on Drive.

## 7. Failure recovery

| Dashboard / run error | Meaning | What to do |
|---|---|---|
| `BACKUP_ENVIRONMENT_UNSET` | Variable missing | Set `BACKUP_ENVIRONMENT` on Render and redeploy. |
| `IDENTITY_UNVERIFIABLE` | Neon tenant/timeline not readable | Production writes stay off by design. Contact Neon support / revisit identity mechanism. |
| `IDENTITY_NOT_CONFIGURED` / `IDENTITY_MISMATCH` | Wrong or missing `BACKUP_EXPECTED_DB_IDENTITY`, or the server points at another branch/database | Re-run the probe; if the database legitimately changed, follow §8. Never "fix" by copying a value you did not verify. |
| `DRIVE_IDENTITY_MISMATCH` / `INCARNATION_MISMATCH` | The Drive tree was written by another database | Check which database the server uses. Do not rotate unless this database is the intended successor. |
| `REGRESSION_DETECTED` | Drive has a newer generation / higher transaction id than the DB (restore, rollback) | §8 rotation. |
| `DRIVE_ROOT_CHANGED` | An Admin picked a different ERP-Files folder after backups started | Pick the original folder again in the Google Drive card. Moving backups to a new folder is not automatic (requires a new installation). |
| `DRIVE_FOLDER_IN_USE` | Enabling on a folder that already contains ERP backups from another database | Choose an empty folder. |
| `SANDBOX_USES_PRODUCTION_FOLDER` | Sandbox server connected to the production folder | Pick a sandbox folder. |
| `DRIVE_REAUTH_REQUIRED` / `DRIVE_NOT_CONNECTED` | OAuth token revoked/expired | Reconnect in the Google Drive card; then **Resume**. |
| `DRIVE_QUOTA_LOW` | Less than the minimum free space | Free space in that Google account; then **Run now**. |
| `TOMBSTONE_PROTECTION_MISSING` | A trigger was dropped | Re-apply the migration (idempotent). |
| `SECRET_DETECTED` | A credential-like string is in business data | Find and remove it from the ERP record (the anomaly names the pattern, never the value); run again. |
| Item `UPLOAD_AMBIGUOUS` | Network outcome unknown | Nothing; the next slice reconciles by file id and intent. |
| Item `MANUALLY_MODIFIED` / `FOLDER_MISSING` | Someone edited/moved/trashed a backup file or folder | Resolve the review item (§6). |

## 8. After a database restore, branch/clone promotion or rebuild

1. Update `BACKUP_EXPECTED_DB_IDENTITY` on Render if the branch changed (re-run the probe).
2. Admin → **Rotate incarnation**, type `ROTATE INCARNATION`, give the reason.
3. Run now. New generations continue above everything already on Drive.

If you forget, the system detects it (identity mismatch, or Drive holding a newer generation / higher transaction id) and blocks backups.

## 9. Restoring data from a backup

Backups are JSON data, not database dumps. Each file has `manifest` (generation, snapshot, capture time, per-section counts and SHA-256)
and `data` (one array per table, original column names, timestamps in UTC). To check integrity, recompute the section hashes as canonical
JSON (keys sorted). For a deleted project, `deleted-project-record.json` lists every record with its source (`tombstone` = exact final
state; `lastBackup` = as of the last verified backup) and states what is missing. Re-importing into the ERP is a manual, reviewed
operation; Neon's own restore remains the first option for whole-database recovery.

## 10. Known limitations and risks

* **UNVERIFIED — production identity:** whether `neon.tenant_id`/`neon.timeline_id` are readable by the app role on production. If not,
  production backups cannot be enabled (fail closed). Evidence: step 2 of §5.
* **UNVERIFIED — real Google behaviour:** generateIds + create-with-id, resumable session status queries and `contentRestrictions` under
  `drive.file`. Evidence: §4 sandbox check. FakeDrive tests do not prove these.
* Google Drive v3 has no conditional writes. A request already sent by a stalled worker cannot be fenced; it is detected and repaired by
  reconciliation (every run checks every accepted file), and Drive's revision history keeps all versions.
* Tombstones protect against application and accidental deletes. A database owner can still drop triggers or use
  `session_replication_role=replica`; the dashboard verifies all 70 triggers and runs refuse to start if any is missing.
* Restore detection relies on the Drive witness; a restore performed before any backup ever ran cannot be detected.
* A lost snapshot is never substituted: recovery is a fresh capture, and a daily whose snapshot is lost is marked missed for that date.
* Moving backups to a different Drive folder is not automated (`DRIVE_ROOT_CHANGED` blocks instead).
* Render free instances sleep; the workflow wakes the service first and runs are resumable.
* The existing ERP suite has 7 pre-existing failures (Phase 4 budget rules ×3, Phase 11 expenses report ×1, Phase 12 legacy SQLite
  backup ×3). They fail identically on the original code, with or without the backup triggers.

## 11. First production backup — runbook and independent verification

Prerequisite: the backend containing the audit-event exclusion (see DESIGN §7) is deployed. **Do not run the first backup before that:** the daily file is immutable and would keep any
login/password/Drive/export audit events it contained.

1. Admin → Backup & Recovery → **Check now** (identity "Healthy", Drive connected, folder verified, triggers 70/70) → **Enable backups** → **Run now**.
2. Wait for status `COMPLETED` (the page refreshes; a run is resumable).
3. Independent, read-only verification (needs the production URL file; never prints credentials):
   `cd backend && npx tsx scripts/backup_verify_run.ts <url-file> --expect-identity=neon:57018190ecd1c99dcb3f435499b4ab9f:e1e2908e07c36702a7acbf3a5fc87ed1:neondb`
   It re-derives each file's exact uploaded bytes from the staged snapshot, checks SHA-256/MD5/size against the verified-file ledger, the manifest counts and section hashes,
   privacy (credential patterns, forbidden keys, users allow-list, excluded audit events, ERP account identifiers), project ↔ folder ↔ file mapping, daily uniqueness/immutability
   and project-vs-daily consistency. (It does not download from Drive: the engine already downloaded and hashed every file after upload and stored the result in the ledger.)
4. Only then add the GitHub secret `BACKUP_AUTOMATION_TOKEN` (exactly the Render value), set the repository variable `BACKUP_AUTOMATION_ENABLED=true`, and run the workflow once with
   *Actions → Nightly backup → Run workflow*. The first scheduled run happens at 20:30 UTC (02:00 IST).

Overdue detection: the dashboard marks a day as **missed** once 2 hours past its 02:00 IST slot have gone by without a verified daily snapshot (there is no separate 26-hour rule).

## 12. Production status, handover and operations checklist (2026-12-01)

**Architecture / schedule.** One frozen database snapshot per run feeds both the daily complete file and every changed project file. GitHub Actions (`.github/workflows/nightly-backup.yml`,
cron `30 20 * * *` UTC = 02:00 Asia/Kolkata, plus manual `workflow_dispatch`) only calls the Render API; the backend does all work. No polling schedule exists.
Drive layout: `ERP-Files/Projects/<CODE> - <NAME>/project-data.json` (updated in place) and `ERP-Files/Daily Complete Backups/YYYY/MM/YYYY-MM-DD.json` (immutable).
A deleted project keeps its folder and `project-data.json`; `deleted-project-record.json` is added once, reconstructed from database tombstones.

**Account ownership.** Drive files belong to the Google account that authorised the app (`jothybuilder@gmail.com`); the app uses the narrow `drive.file` scope, so it can only see files it created.

**Required configuration (names only; never record values).**
* Render: `BACKUP_ENVIRONMENT=production`, `BACKUP_EXPECTED_DB_IDENTITY`, `BACKUP_AUTOMATION_TOKEN`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_TOKEN_ENCRYPTION_KEY`.
* GitHub → Settings → Secrets and variables → Actions: secret `BACKUP_AUTOMATION_TOKEN` (identical to Render); variable `BACKUP_AUTOMATION_ENABLED` (`true` turns the schedule on, anything else skips scheduled runs; manual dispatch always works);
  optional `BACKUP_API_BASE_URL` (default `https://erp-zyqr.onrender.com`).

**Checking it.** GitHub → Actions → *Nightly backup* (the run summary shows run id, status, item counts, open review items). In the ERP: Admin → Backup & Recovery (health, last verified daily, next run, missed days, review items, storage).
Independent database-side check: `backend/scripts/backup_verify_run.ts` (see §11). Independent Drive-side check: download the file from Drive and compare its size and SHA-256 with the ledger values shown by the verifier;
the verifier itself does **not** download from Drive.

**Troubleshooting.** Dashboard shows the blocking code (identity, folder, Drive auth, quota, missing triggers). *Check now* re-runs pre-flight; *Retry/Resume* continue with the same snapshot. A workflow that stays "waiting" on the same
error for ~5 minutes stops with "Admin action required". Render may cold-start; the workflow waits up to two minutes for `/api/health`.

**Re-authorising Google Drive.** Backup & Recovery → Google Drive → reconnect with the same Google account and re-select the same `ERP-Files` folder. A different account or folder is refused as a folder mismatch until an Admin rotates deliberately.

**Storage.** A personal Google account has 15 GB shared with Gmail/Photos; the dashboard warns as free space falls and refuses to start a run below the safety margin. Nothing is bought automatically; the system never deletes anything on Drive.

**Known limitations.** Google Drive has no true conditional write; a very late in-flight upload is detected and repaired at the next run rather than prevented. Daily files are immutable, so a privacy rule change only affects later files.
Database-level protection depends on the 70 triggers; deletes made outside them (e.g. after a restore) are reported honestly as "no tombstone protection". Neon point-in-time restore remains the first option for whole-database recovery.

**Transferring ownership to the client.** (1) Client creates/owns a Google account and shares nothing by default; (2) Admin disconnects Drive, the client authorises and selects a new `ERP-Files` folder, then an Admin performs a controlled incarnation rotation
(§8) so the new folder is bound; (3) transfer GitHub repository, Render and Neon ownership and re-create the secrets/variables above under the client's accounts; (4) keep the old Drive folder until the client confirms a verified new daily file.


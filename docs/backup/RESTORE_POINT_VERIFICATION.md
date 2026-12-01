# Restore-point verification report (preserved record)

Date: 2026-12-01. All checks below were **read-only** (`BEGIN READ ONLY` … `ROLLBACK`). No connection strings are recorded here.

## Branches

| Branch | Role | Endpoint (direct) | Timeline |
|---|---|---|---|
| production | live | `ep-frosty-moon-bi9zora7` | `e1e2908e07c36702a7acbf3a5fc87ed1` |
| `before-backup-migration-2026-11-30` | **rehearsal target** — the migration was applied here (22/22 checks passed). No longer pristine. | `ep-autumn-night-bi26uws5` | `fe7ddb331d9be573faf3e53f226098f5` |
| **`before-backup-migration-final`** | **pre-migration restore checkpoint (accepted by the owner)** — no migration applied | `ep-broad-tree-bie1b1n4` | `ab6f3e280b50495d0171c5a5d1157365` |

Neon project (tenant) id is identical on all three: `57018190ecd1c99dcb3f435499b4ab9f`.

## Verification of `before-backup-migration-final`

| # | Check | Result |
|---|---|---|
| – | Direct (unpooled) endpoint, not production | PASS |
| 1 | Same Neon project as production (tenant id) | PASS |
| 2 | Different timeline from production | PASS |
| 3 | `BackupState` does not exist | PASS |
| 5 | No migration applied: 0 backup tables / 0 `jb_backup*` triggers / 0 `jb_backup*` functions | PASS |
| – | Table set = the 22 pre-backup tables | PASS |
| – | Columns, indexes, constraints identical to the baseline (incl. known `GoogleDriveConnection.updatedAt` default) | PASS |
| 4 | Business data (row counts + content hashes, 22 tables) matches the baseline | **21 tables identical; `AuditLog` 12 → 13 rows** |

PostgreSQL 18.7, 17 rows in total (baseline: 16).

### The one difference (accepted by the owner)
One extra `AuditLog` row on the final branch: `action=LOGIN`, `entity=USER`, 2026-12-01 04:12:36 UTC (09:42 IST) — production activity that happened after the first
branch was copied. All 12 baseline rows are present and unchanged; none missing, none altered.
The baseline is the first restore-point branch (existing tables are unchanged by the migration, verified 22/22), because the verification was not
allowed to connect to production.

## Rehearsal on `before-backup-migration-2026-11-30` (22/22 checks)
13 backup tables, one `BackupState` (PRIMARY, backups disabled, not bound) and one `BackupIncarnation` row, 13 functions, exactly 70 triggers (all enabled, set
equals the expected list), all 22 pre-existing tables identical in row counts and content, structure of all 35 tables and the function/trigger definitions
byte-identical to the verified reference (old Prisma schema + migration; empty Prisma diff).

Approved, exact, known difference: `GoogleDriveConnection."updatedAt"` has `DEFAULT CURRENT_TIMESTAMP` in the database (created by
`2026-11-29_google_drive_oauth.sql`, line 22) but not in `schema.prisma`. Every other difference is a hard stop.

## Retention
Neither restore-point branch may be modified or deleted. **Owner action (cannot be verified from here):** in the Neon console confirm that
`before-backup-migration-final` has **no expiration/auto-delete** setting and, if available on the plan, mark it protected.

## Update 2026-12-01 (after the production migration)
Re-verified read-only after the production migration: `before-backup-migration-final` is unchanged (22 tables, 17 rows, no backup objects; same accepted `AuditLog` difference relative to the first branch), and
`before-backup-migration-2026-11-30` still holds the rehearsal state (70 triggers, 1 `BackupState` row). Immediately before the production apply, `before-backup-migration-final` was identical to production in all 22 tables.
It is now a true pre-migration checkpoint: production has since gained the 13 backup tables, 13 functions, 70 triggers and 2 seed rows. See `PRODUCTION_MIGRATION_PLAN.md` §8.

> Correction: an earlier version of this report (and of the chat summary) showed that login at "2026-11-30 22:42 UTC"; the scripts' database driver shifted timestamps by +5:30. The values above are the raw stored UTC times.
